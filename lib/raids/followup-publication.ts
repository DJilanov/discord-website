import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { raidService } from "./service";
import { raidDiscordSettings } from "./discord-settings";
import { raidResultsConfig, type RaidResultsConfig } from "./results-config";
import { hasConfirmedRaidClear } from "./results-contracts";
import { RaidDiscordError } from "./discord-delivery";
import {
  followupDiscord,
  type FollowupPublicationTransport,
} from "./followup-discord";

export async function publishRaidFollowup(
  database: PrismaClient = db,
  provided?: FollowupPublicationTransport,
  configuration?: RaidResultsConfig,
): Promise<number> {
  const config = configuration ?? (await raidResultsConfig());
  const settings = raidDiscordSettings();
  if (!config || !settings) return 0;
  const row = await database.$transaction(async (client) => {
    const [candidate] = await client.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "ForeverRaidFollowup" WHERE "targetEventId" IS NOT NULL
      AND "publicationStatus" IN ('pending','publishing','uncertain') AND "publicationNextAttemptAt" <= NOW()
      AND ("publicationLeaseUntil" IS NULL OR "publicationLeaseUntil" < NOW())
      ORDER BY "publicationNextAttemptAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
    if (!candidate) return null;
    return client.foreverRaidFollowup.update({
      where: { id: candidate.id },
      data: {
        publicationStatus: "publishing",
        publicationAttempts: { increment: 1 },
        publicationLeaseId: randomUUID(),
        publicationLeaseUntil: new Date(Date.now() + 180000),
      },
    });
  });
  if (!row?.targetEventId) return 0;
  const owned = { id: row.id, publicationLeaseId: row.publicationLeaseId };
  let creating = false;
  let uncertain = row.publicationError === "create_started";
  try {
    const [source, target, organizer] = await Promise.all([
      database.foreverRaidEvent.findUniqueOrThrow({
        where: { id: row.sourceEventId },
        include: { result: true, discordPost: true },
      }),
      database.foreverRaidEvent.findUniqueOrThrow({
        where: { id: row.targetEventId },
      }),
      database.foreverMember.findUniqueOrThrow({ where: { id: row.actorId } }),
    ]);
    if (
      !organizer.active ||
      target.organizerId !== organizer.id ||
      target.status !== "open" ||
      target.signupClosesAt <= new Date() ||
      source.status !== "finished" ||
      !hasConfirmedRaidClear(source.result?.published) ||
      source.discordPost?.guildId !== config.guildId ||
      source.discordPost.visibility !== "community" ||
      !source.discordPost.messageId ||
      !source.discordPost.confirmedAt ||
      !source.discordPost.approvedAt
    )
      throw new RaidDiscordError(403);
    const view = await raidService(database).get(organizer, target.id);
    const transport = provided ?? followupDiscord(config);
    await transport.verify(organizer.discordId);
    let threadId = row.threadId;
    if (!threadId && uncertain) {
      threadId = await transport.find(view);
      if (!threadId) {
        await database.foreverRaidFollowup.updateMany({
          where: owned,
          data: {
            publicationStatus: "uncertain",
            publicationError: "create_started",
            publicationLeaseId: null,
            publicationLeaseUntil: null,
            publicationNextAttemptAt: new Date(Date.now() + 300000),
          },
        });
        return 1;
      }
    }
    if (!threadId) {
      const claim = await database.foreverRaidFollowup.updateMany({
        where: { ...owned, publicationLeaseUntil: { gt: new Date() } },
        data: { publicationError: "create_started" },
      });
      if (!claim.count) return 0;
      creating = true;
      threadId = await transport.create(view);
      // Save Discord's receipt before attaching the authoritative post. A failed
      // attachment resumes from this receipt without creating another thread.
      const receipt = await database.foreverRaidFollowup.updateMany({
        where: owned,
        data: { threadId },
      });
      if (!receipt.count) return 0;
      creating = false;
    }
    uncertain = false;
    await database.$transaction(async (client) => {
      const [lease] = await client.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "ForeverRaidFollowup" WHERE "id" = ${row.id} AND "publicationLeaseId" = ${row.publicationLeaseId}
        AND "publicationLeaseUntil" > NOW() FOR UPDATE`;
      if (!lease) return;
      await client.$queryRaw`SELECT "id" FROM "ForeverRaidEvent" WHERE "id" = ${target.id} FOR UPDATE`;
      const current = await client.foreverRaidEvent.findUniqueOrThrow({
        where: { id: target.id },
      });
      const existing = await client.foreverRaidDiscordPost.findUnique({
        where: { eventId: target.id },
      });
      if (
        existing &&
        (existing.guildId !== config.guildId ||
          existing.channelId !== threadId ||
          existing.messageId !== threadId)
      )
        throw new Error("Next raid already has another authoritative post.");
      if (!existing)
        await client.foreverRaidDiscordPost.create({
          data: {
            eventId: target.id,
            guildId: config.guildId,
            channelId: threadId!,
            messageId: threadId!,
            origin: settings.origin,
            visibility: "community",
            label: "KFC / Forever raid forum",
            confirmedAt: new Date(),
            approvedAt: current.version === view.version ? new Date() : null,
            approvedBy:
              current.version === view.version ? organizer.discordId : null,
            status: "pending",
            desiredVersion: current.version,
            deliveredVersion: view.version,
          },
        });
      await client.foreverRaidFollowup.update({
        where: { id: row.id },
        data: {
          publicationStatus: "sent",
          publicationError: null,
          threadId,
          publicationLeaseId: null,
          publicationLeaseUntil: null,
        },
      });
      await client.foreverRaidAudit.create({
        data: {
          eventId: target.id,
          actorId: organizer.discordId,
          action: "published_next_week_raid",
          details: { sourceEventId: source.id, followupId: row.id, threadId },
        },
      });
    });
  } catch (error: unknown) {
    const definite = error instanceof RaidDiscordError;
    const unknownCreate =
      uncertain || (creating && (!definite || error.status >= 500));
    await database.foreverRaidFollowup.updateMany({
      where: owned,
      data: {
        publicationStatus: unknownCreate
          ? "uncertain"
          : definite && (error.status === 429 || error.status >= 500)
            ? "pending"
            : "blocked",
        publicationError: unknownCreate
          ? "create_started"
          : definite
            ? `discord_${error.status}`
            : "publication_review_required",
        publicationLeaseId: null,
        publicationLeaseUntil: null,
        publicationNextAttemptAt: new Date(Date.now() + 60000),
      },
    });
  }
  return 1;
}
