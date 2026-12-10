import "../scripts/env";
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { Pool } from "pg";
import { Prisma, PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  getRaidResult,
  saveRaidResult,
  publishRaidResult,
  retryRaidResult,
} from "../lib/raids/results-service";
import { runRaidResults } from "../lib/raids/results-worker";
import { raidService } from "../lib/raids/service";
import { clearSummary } from "../lib/raids/results-presentation";
import type { ResultTransport } from "../lib/raids/results-discord";
import { completeManagedRaidEvents } from "../lib/kfc-raiding/completed-events";
import { raidingConfigSchema } from "../lib/kfc-raiding/contracts";
import { managedSessions } from "../lib/kfc-raiding/sources";
import { upcomingSessions } from "../lib/kfc-raiding/presentation";

test("Raid results PostgreSQL: authorization, atomic finishing, retry recovery and corrections", async (context) => {
  const url = new URL(process.env.DATABASE_URL || "postgresql://invalid");
  assert(
    ["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "55432",
    "Results tests require isolated local PostgreSQL on port 55432.",
  );
  const schema = `raid_results_${randomUUID().replaceAll("-", "")}`;
  const admin = new Pool({ connectionString: url.toString(), max: 1 });
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new Pool({
    connectionString: url.toString(),
    options: `-c search_path=${schema}`,
    max: 8,
  });
  const database = new PrismaClient({
    adapter: new PrismaPg(pool, { schema }),
  });
  const before = {
    enabled: process.env.FOREVER_RAIDS_ENABLED,
    access: process.env.FOREVER_RAIDS_ACCESS_MODE,
  };
  process.env.FOREVER_RAIDS_ENABLED = "true";
  process.env.FOREVER_RAIDS_ACCESS_MODE = "members";
  const config = {
    guildId: "1411533815356194968" as const,
    applicationId: "1554796912673169428" as const,
    sourceForumId: "1565932273944231957" as const,
    forumId: "1579000000000000010",
    summaryThreadId: "1579000000000000011",
  };
  try {
    for (const name of (await readdir("prisma/migrations"))
      .filter(
        (name) =>
          name.endsWith(".sql") &&
          (name.startsWith("001_") ||
            (Number(name.slice(0, 3)) >= 14 &&
              Number(name.slice(0, 3)) <= 32) ||
            [35, 36, 37, 38, 39, 40, 42, 43, 44, 45].includes(Number(name.slice(0, 3)))),
      )
      .sort())
      await pool.query(await readFile(`prisma/migrations/${name}`, "utf8"));
    const owner = await database.foreverMember.create({
      data: {
        discordId: "1557000000000000001",
        displayName: "Synthetic organizer",
      },
    });
    const outsider = await database.foreverMember.create({
      data: {
        discordId: "1557000000000000002",
        displayName: "Other organizer",
      },
    });
    const event = await database.foreverRaidEvent.create({
      data: {
        requestKey: randomUUID(),
        requestHash: "a".repeat(64),
        organizerId: owner.id,
        audience: [owner.discordId, outsider.discordId],
        game: "forever",
        title: "Synthetic completed raid",
        eventType: "raid",
        raidName: "Barrow Deeps",
        region: "EU",
        faction: "Alliance",
        ruleset: "PvP",
        description: "Synthetic test only",
        leaderName: "DJ",
        assistantName: "Vargos",
        startsAt: new Date(Date.now() - 7200000),
        endsAt: new Date(Date.now() + 7200000),
        signupClosesAt: new Date(Date.now() - 8100000),
        reservesCloseAt: new Date(Date.now() - 8100000),
        capacity: 10,
        roleCaps: { tank: 2, healer: 2, damage: 6 },
        admission: "open",
        reserveLimit: 0,
        allowDuplicates: false,
        hardReserves: [],
        discordPost: {
          create: {
            guildId: config.guildId,
            channelId: "1565939887604244533",
            messageId: "1565939887604244533",
            origin: "https://www.wowforeverdiscord.online",
            visibility: "community",
            confirmedAt: new Date(),
            approvedAt: new Date(),
            approvedBy: owner.discordId,
            desiredVersion: 1,
            deliveredVersion: 1,
            status: "sent",
          },
        },
      },
    });
    const image = { key: "synthetic.webp", sha256: "b".repeat(64), size: 100 };
    const input = {
      outcome: "full_clear",
      completedAt: new Date().toISOString(),
      finalBoss: "Final guardian",
      recap: "Clean run",
      logsUrl: "",
      eventVersion: 1,
      resultVersion: 0,
    };
    await context.test(
      "only the organizer can read or change the result",
      async () => {
        await assert.rejects(
          getRaidResult(outsider, event.id, database, config),
          /organizer/,
        );
        await assert.rejects(
          saveRaidResult(outsider, event.id, input, image, database, config),
          /organizer/,
        );
        assert.equal(await database.foreverRaidResult.count(), 0);
      },
    );
    await context.test(
      "full clears require a real screenshot field and cannot be future dated",
      async () => {
        await assert.rejects(
          saveRaidResult(owner, event.id, input, undefined, database, config),
          /screenshot/,
        );
        await assert.rejects(
          saveRaidResult(
            owner,
            event.id,
            {
              ...input,
              completedAt: new Date(Date.now() + 86400000).toISOString(),
            },
            image,
            database,
            config,
          ),
          /future/,
        );
      },
    );
    let draft = await saveRaidResult(
      owner,
      event.id,
      input,
      image,
      database,
      config,
    );
    await context.test(
      "preview does not finish the event or publish a screenshot",
      async () => {
        assert.equal(draft.published, null);
        assert.equal(
          (
            await database.foreverRaidEvent.findUniqueOrThrow({
              where: { id: event.id },
            })
          ).status,
          "open",
        );
      },
    );
    const publication = {
      eventVersion: 1,
      resultVersion: draft.version,
      requestKey: randomUUID(),
      confirm: true,
    };
    await context.test(
      "missing screenshot bytes cannot be published",
      async () => {
        await assert.rejects(
          publishRaidResult(owner, event.id, publication, database, config),
          /screenshot is missing/,
        );
        assert.equal(
          (
            await database.foreverRaidEvent.findUniqueOrThrow({
              where: { id: event.id },
            })
          ).status,
          "open",
        );
      },
    );
    const checkedFixtureImage = async (): Promise<void> => {};
    await context.test(
      "concurrent identical publishes finish once and replay without duplicate audit entries",
      async () => {
        await Promise.all([
          publishRaidResult(
            owner,
            event.id,
            publication,
            database,
            config,
            checkedFixtureImage,
          ),
          publishRaidResult(
            owner,
            event.id,
            publication,
            database,
            config,
            checkedFixtureImage,
          ),
        ]);
        const current = await database.foreverRaidEvent.findUniqueOrThrow({
          where: { id: event.id },
        });
        assert.equal(current.status, "finished");
        assert.equal(current.version, 2);
        assert.equal(
          await database.foreverRaidAudit.count({
            where: { eventId: event.id, action: "result_published" },
          }),
          1,
        );
        await assert.rejects(
          raidService(database).manage(owner, event.id, {
            action: "cancel",
            version: 2,
            reason: "Cannot reopen history",
          }),
          /finished/,
        );
      },
    );
    let posts = 0,
      edits = 0,
      archives = 0,
      restores = 0,
      lost = true;
    const threadId = "1579000000000000020";
    const transport: ResultTransport = {
      verify: async (): Promise<void> => {},
      find: async (): Promise<string | null> => (posts ? threadId : null),
      publish: async (_id, _rev, _result, oldId): Promise<string> => {
        if (oldId) edits++;
        else posts++;
        if (lost) {
          lost = false;
          throw new Error("Lost successful response");
        }
        return threadId;
      },
      archive: async (
        _id,
        _channel,
        _message,
        _panel,
        completed = true,
      ): Promise<void> => {
        if (completed) archives++;
        else restores++;
      },
      summary: async (): Promise<void> => {},
    };
    await context.test(
      "a lost create response is reconciled, never blindly posted again",
      async () => {
        const work = await Promise.all([
          runRaidResults(database, transport, config),
          runRaidResults(database, transport, config),
        ]);
        assert.deepEqual(work.sort(), [0, 1]);
        assert.equal(
          (await getRaidResult(owner, event.id, database, config)).status,
          "uncertain",
        );
        await database.foreverRaidResult.update({
          where: { eventId: event.id },
          data: { nextAttemptAt: new Date() },
        });
        await runRaidResults(database, transport, config);
        const saved = await getRaidResult(owner, event.id, database, config);
        assert.equal(saved.status, "sent");
        assert(saved.archiveDone);
        assert.equal(posts, 1);
        assert.equal(edits, 1);
        assert.equal(archives, 1);
        assert.equal(await runRaidResults(database, transport, config), 0);
      },
    );
    await context.test(
      "corrections edit one history card, retain its proof history and update totals",
      async () => {
        draft = await getRaidResult(owner, event.id, database, config);
        draft = await saveRaidResult(
          owner,
          event.id,
          {
            ...input,
            outcome: "partial",
            eventVersion: draft.eventVersion,
            resultVersion: draft.version,
          },
          undefined,
          database,
          config,
        );
        assert.equal(
          draft.published?.outcome,
          "full_clear",
          "Editing a draft must not change the live result",
        );
        await publishRaidResult(
          owner,
          event.id,
          {
            ...publication,
            eventVersion: draft.eventVersion,
            resultVersion: draft.version,
            requestKey: randomUUID(),
          },
          database,
          config,
        );
        await runRaidResults(database, transport, config);
        assert.equal(posts, 1);
        assert.equal(edits, 2);
        const rows = await database.foreverRaidResult.findMany();
        assert.equal(clearSummary(rows).total, 0);
        assert.equal(
          (
            await database.foreverRaidEvent.findUniqueOrThrow({
              where: { id: event.id },
            })
          ).status,
          "locked",
        );
        assert.equal(
          (await getRaidResult(owner, event.id, database, config)).archiveDone,
          false,
        );
        assert.equal(restores, 1);
        assert.equal(
          archives,
          1,
          "A partial report must not archive the signup",
        );
        assert.equal(
          await database.foreverRaidAudit.count({
            where: { eventId: event.id, action: "result_published" },
          }),
          2,
        );
      },
    );
    await context.test(
      "an expired raid with no clear remains listed; a first partial report never archives it",
      async () => {
        const base = await database.foreverRaidEvent.findUniqueOrThrow({
          where: { id: event.id },
        });
        const oldStart = new Date(Date.now() - 20 * 86400000);
        const pending = await database.foreverRaidEvent.create({
          data: {
            ...base,
            slotRequirements: [],
            reserveGroups: [],
            id: randomUUID().replaceAll("-", ""),
            requestKey: randomUUID(),
            status: "open",
            version: 1,
            roleCaps: { tank: 2, healer: 2, damage: 6 },
            reserveLimits: Prisma.DbNull,
            startsAt: oldStart,
            endsAt: new Date(oldStart.getTime() + 7200000),
            signupClosesAt: new Date(oldStart.getTime() - 3600000),
            reservesCloseAt: new Date(oldStart.getTime() - 3600000),
            discordPost: {
              create: {
                guildId: config.guildId,
                channelId: "1579000000000000041",
                messageId: "1579000000000000041",
                origin: "https://www.wowforeverdiscord.online",
                visibility: "community",
                approvedAt: new Date(),
                approvedBy: owner.discordId,
                confirmedAt: new Date(),
                desiredVersion: 1,
                deliveredVersion: 1,
                status: "sent",
              },
            },
          },
        });
        const space = {
          categoryId: config.sourceForumId,
          forumId: config.sourceForumId,
          forumGuideId: config.summaryThreadId,
          chatId: config.sourceForumId,
          alertRoleId: config.sourceForumId,
          schedule: {
            channelId: config.sourceForumId,
            messageId: config.sourceForumId,
          },
          alerts: {
            channelId: config.sourceForumId,
            messageId: config.sourceForumId,
          },
          tags: {},
        };
        const calendar = raidingConfigSchema.parse({
          version: 1,
          guildId: config.guildId,
          applicationId: config.applicationId,
          hub: space.schedule,
          spaces: { forever: space, tbc: space },
        });
        assert(
          (await managedSessions(database, calendar, new Date())).some(
            (row) => row.key === `managed:${pending.id}`,
          ),
        );
        let progress = await saveRaidResult(
          owner,
          pending.id,
          {
            ...input,
            outcome: "partial",
            finalBoss: "",
            eventVersion: 1,
            resultVersion: 0,
          },
          undefined,
          database,
          config,
        );
        progress = await publishRaidResult(
          owner,
          pending.id,
          {
            ...publication,
            eventVersion: progress.eventVersion,
            resultVersion: progress.version,
            requestKey: randomUUID(),
          },
          database,
          config,
        );
        assert.equal(
          (
            await database.foreverRaidEvent.findUniqueOrThrow({
              where: { id: pending.id },
            })
          ).status,
          "open",
        );
        await runRaidResults(
          database,
          {
            ...transport,
            publish: async () => {
              throw new Error(
                "A first partial result cannot create a clear card",
              );
            },
            archive: async () => {
              throw new Error("A partial result cannot archive the signup");
            },
          },
          config,
        );
        progress = await getRaidResult(owner, pending.id, database, config);
        assert.equal(progress.status, "sent");
        assert.equal(progress.archiveDone, false);
        const sessions = await managedSessions(database, calendar, new Date());
        assert(
          upcomingSessions(sessions, "forever", new Date(), 60, true).some(
            (row) => row.key === `managed:${pending.id}`,
          ),
        );
      },
    );
    await context.test(
      "missing receipts on an uncertain create hold for review instead of duplicating",
      async () => {
        await database.foreverRaidEvent.update({
          where: { id: event.id },
          data: { status: "finished" },
        });
        await database.foreverRaidResult.update({
          where: { eventId: event.id },
          data: {
            status: "uncertain",
            threadId: null,
            nextAttemptAt: new Date(),
            published: {
              ...((
                await database.foreverRaidResult.findUniqueOrThrow({
                  where: { eventId: event.id },
                })
              ).published as object),
              outcome: "full_clear",
            },
          },
        });
        await runRaidResults(
          database,
          { ...transport, find: async (): Promise<null> => null },
          config,
        );
        assert.equal(
          (await getRaidResult(owner, event.id, database, config)).status,
          "blocked",
        );
        await retryRaidResult(owner, event.id, database, config);
        assert.equal(
          (await getRaidResult(owner, event.id, database, config)).status,
          "uncertain",
        );
        assert.equal(posts, 1);
      },
    );
    await context.test(
      "native events close through valid transitions and ignore other organizers",
      async () => {
        const nativeId = "1579000000000000030";
        const space = {
          categoryId: config.sourceForumId,
          forumId: config.sourceForumId,
          forumGuideId: config.summaryThreadId,
          chatId: config.sourceForumId,
          alertRoleId: config.sourceForumId,
          schedule: {
            channelId: config.sourceForumId,
            messageId: config.sourceForumId,
          },
          alerts: {
            channelId: config.sourceForumId,
            messageId: config.sourceForumId,
          },
          tags: {},
        };
        const calendar = raidingConfigSchema.parse({
          version: 1,
          guildId: config.guildId,
          applicationId: config.applicationId,
          hub: space.schedule,
          spaces: { forever: space, tbc: space },
          managedNativeEvents: { [event.id]: nativeId },
        });
        const statuses: number[] = [];
        const previousToken = process.env.KFCBOT_TOKEN;
        process.env.KFCBOT_TOKEN = "synthetic-test-only";
        try {
          await completeManagedRaidEvents(
            database,
            calendar,
            async (raw, init): Promise<Response> => {
              const route = String(raw);
              if (route.endsWith("/users/@me"))
                return Response.json({ id: config.applicationId, bot: true });
              if (init?.method === "PATCH") {
                const status = Number(JSON.parse(String(init.body)).status);
                statuses.push(status);
                return Response.json({
                  id: nativeId,
                  guild_id: config.guildId,
                  status,
                });
              }
              return Response.json([
                {
                  id: nativeId,
                  guild_id: config.guildId,
                  creator_id: config.applicationId,
                  status: 1,
                  entity_metadata: {
                    location: `https://discord.com/channels/${config.guildId}/1565939887604244533/1565939887604244533`,
                  },
                },
                {
                  id: "1579000000000000031",
                  guild_id: config.guildId,
                  creator_id: "1557000000000000009",
                  status: 1,
                  entity_metadata: null,
                },
              ]);
            },
          );
          assert.deepEqual(statuses, [2, 3]);
        } finally {
          if (previousToken === undefined) delete process.env.KFCBOT_TOKEN;
          else process.env.KFCBOT_TOKEN = previousToken;
        }
      },
    );
    await context.test(
      "a worker whose lease was replaced cannot publish or overwrite the new lease",
      async () => {
        await database.foreverRaidResult.update({
          where: { eventId: event.id },
          data: {
            status: "pending",
            nextAttemptAt: new Date(),
            leaseId: null,
            leaseUntil: null,
          },
        });
        const newerLease = randomUUID();
        const changed = await runRaidResults(
          database,
          {
            ...transport,
            verify: async (): Promise<void> => {
              await database.foreverRaidResult.update({
                where: { eventId: event.id },
                data: {
                  leaseId: newerLease,
                  leaseUntil: new Date(Date.now() + 180000),
                },
              });
            },
          },
          config,
        );
        assert.equal(changed, 0);
        assert.equal(posts, 1);
        assert.equal(
          (
            await database.foreverRaidResult.findUniqueOrThrow({
              where: { eventId: event.id },
            })
          ).leaseId,
          newerLease,
        );
      },
    );
  } finally {
    if (before.enabled === undefined) delete process.env.FOREVER_RAIDS_ENABLED;
    else process.env.FOREVER_RAIDS_ENABLED = before.enabled;
    if (before.access === undefined)
      delete process.env.FOREVER_RAIDS_ACCESS_MODE;
    else process.env.FOREVER_RAIDS_ACCESS_MODE = before.access;
    await database.$disconnect();
    await pool.end();
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
