import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { SITE_URL } from "@/lib/config";
import { raidService } from "./service";
import { discordEventPanel } from "./discord-panel";
import { raidResultsConfig, type RaidResultsConfig } from "./results-config";
import { resultSnapshotSchema } from "./results-contracts";
import { clearSummary } from "./results-presentation";
import {
  resultsDiscord,
  ResultDiscordError,
  type ResultTransport,
} from "./results-discord";

export async function runRaidResults(
  database: PrismaClient = db,
  provided?: ResultTransport,
  configuration?: RaidResultsConfig,
): Promise<number> {
  const config = configuration ?? (await raidResultsConfig());
  if (!config) return 0;
  const job = await database.$transaction(async (client) => {
    const [candidate] = await client.$queryRaw<Array<{ eventId: string }>>`
      SELECT "eventId" FROM "ForeverRaidResult"
      WHERE "status" IN ('pending','uncertain','delivering') AND "nextAttemptAt" <= NOW()
      AND ("leaseUntil" IS NULL OR "leaseUntil" < NOW())
      ORDER BY "nextAttemptAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
    if (!candidate) return null;
    const old = await client.foreverRaidResult.findUniqueOrThrow({
      where: { eventId: candidate.eventId },
    });
    const row = await client.foreverRaidResult.update({
      where: { eventId: old.eventId },
      data: {
        status: "delivering",
        leaseId: randomUUID(),
        leaseUntil: new Date(Date.now() + 180000),
        attempts: { increment: 1 },
      },
    });
    return {
      row,
      uncertain: old.status === "uncertain" || old.status === "delivering",
    };
  });
  if (!job) return 0;
  const { row } = job;
  const claimed = {
    eventId: row.eventId,
    leaseId: row.leaseId,
    publishedVersion: row.publishedVersion,
  };
  async function checkLease(): Promise<void> {
    const current = await database.foreverRaidResult.findUnique({
      where: { eventId: row.eventId },
      select: { leaseId: true, leaseUntil: true },
    });
    if (
      current?.leaseId !== row.leaseId ||
      !current.leaseUntil ||
      current.leaseUntil <= new Date()
    )
      throw new ResultLeaseLost();
  }
  let creating = false;
  let threadId = row.threadId;
  try {
    const transport = provided ?? resultsDiscord(config);
    await transport.verify();
    const result = resultSnapshotSchema.parse(row.published);
    const event = await database.foreverRaidEvent.findUniqueOrThrow({
      where: { id: row.eventId },
      include: { discordPost: true, organizer: true },
    });
    const completed = result.outcome === "full_clear";
    if (
      (completed ? event.status !== "finished" : event.status === "finished") ||
      !event.discordPost?.messageId ||
      event.discordPost.guildId !== config.guildId
    )
      throw new Error("Completed raid source changed.");
    if (job.uncertain && !threadId) {
      threadId = await transport.find(row.eventId);
      if (!threadId && result.outcome === "full_clear") {
        await database.foreverRaidResult.updateMany({
          where: claimed,
          data: {
            status: "blocked",
            lastError: "uncertain_create",
            leaseId: null,
            leaseUntil: null,
          },
        });
        return 1;
      }
    }
    if (result.outcome === "full_clear" || threadId) {
      await checkLease();
      creating = !threadId;
      threadId = await transport.publish(
        row.eventId,
        row.publishedVersion,
        result,
        threadId,
      );
      const saved = await database.foreverRaidResult.updateMany({
        where: claimed,
        data: { threadId, deliveredVersion: row.publishedVersion },
      });
      if (!saved.count) throw new ResultLeaseLost();
      creating = false;
    }
    await checkLease();
    if (completed || row.archiveDone)
      await transport.archive(
        row.eventId,
        event.discordPost.channelId,
        event.discordPost.messageId,
        discordEventPanel(
          await raidService(database).get(event.organizer, event.id),
          SITE_URL,
        ),
        completed,
      );
    await database.$transaction(
      async (client) => {
        // Prisma cannot deserialize PostgreSQL's void return type.
        await client.$queryRaw`SELECT pg_advisory_xact_lock(193002041)::text`;
        const summary = clearSummary(
          await client.foreverRaidResult.findMany({
            where: { published: { not: Prisma.DbNull } },
            select: {
              published: true,
              threadId: true,
              publishedVersion: true,
              deliveredVersion: true,
            },
          }),
        );
        await transport.summary(summary);
      },
      { timeout: 30000 },
    );
    await database.foreverRaidDiscordPost.updateMany({
      where: { eventId: row.eventId, desiredVersion: event.version },
      data: {
        deliveredVersion: event.version,
        status: "sent",
        lastError: null,
      },
    });
    await database.foreverRaidResult.updateMany({
      where: claimed,
      data: {
        status: "sent",
        deliveredVersion: row.publishedVersion,
        archiveDone: completed,
        leaseId: null,
        leaseUntil: null,
        lastError: null,
      },
    });
    return 1;
  } catch (error: unknown) {
    if (error instanceof ResultLeaseLost) return 0;
    const definite = error instanceof ResultDiscordError;
    const uncertain = creating && (!definite || error.status >= 500);
    await database.foreverRaidResult.updateMany({
      where: claimed,
      data: {
        status: uncertain
          ? "uncertain"
          : definite && (error.status === 429 || error.status >= 500)
            ? "pending"
            : "blocked",
        lastError: uncertain
          ? "uncertain_create"
          : definite
            ? `discord_${error.status}`
            : "delivery_review_required",
        leaseId: null,
        leaseUntil: null,
        nextAttemptAt: new Date(Date.now() + 60000),
      },
    });
    return 1;
  }
}

class ResultLeaseLost extends Error {}
