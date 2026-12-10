import "../scripts/env";
import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { Pool } from "pg";
import {
  PrismaClient,
  type ForeverRaidEvent,
  type ForeverMember,
  type ForeverRaidFollowupInvitation,
} from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { raidService } from "../lib/raids/service";
import {
  createRaidFollowup,
  getRaidFollowup,
  retryRaidFollowupInvitations,
} from "../lib/raids/followups";
import {
  runRaidFollowupInvitations,
  deliverRaidFollowupInvitation,
} from "../lib/raids/followup-delivery";
import { followupInteraction } from "../lib/raids/followup-interactions";
import { nextWeeklyRaidStart } from "../lib/raids/time";
import { resultSnapshotSchema } from "../lib/raids/results-contracts";
import {
  runNativeRaidWork,
  type NativeWorkerTransport,
} from "../lib/raids/native-worker";
import {
  nativeMessageSchema,
  type NativeMessage,
} from "../lib/raids/native-contracts";
import {
  storedCharacterSchema,
  type CharacterView,
  type MemberIdentity,
  type EventInput,
} from "../lib/raids/contracts";
import type { RosterDeliveryTransport } from "../lib/raids/roster-confirmation-delivery";
import { eventPolicyChecksum } from "../lib/raids/event-policy";
import { publishRaidFollowup } from "../lib/raids/followup-publication";
import { followupDiscord } from "../lib/raids/followup-discord";
import { z } from "zod";
import { defaultPreparation } from "../lib/raids/roster-confirmation-contracts";

test("Next-week raids PostgreSQL: resumable creation, private delivery and atomic quick signup", async (context) => {
  const url = new URL(process.env.DATABASE_URL || "postgresql://invalid");
  assert(
    ["localhost", "127.0.0.1"].includes(url.hostname) && url.port === "55432",
    "Use isolated PostgreSQL on port 55432.",
  );
  const schema = `raid_followup_${randomUUID().replaceAll("-", "")}`;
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
  const config = {
    guildId: "1411533815356194968" as const,
    applicationId: "1554796912673169428" as const,
    sourceForumId: "1565932273944231957" as const,
    forumId: "1579000000000000010",
    summaryThreadId: "1579000000000000011",
  };
  const ids = Array.from({ length: 5 }, (_, index) =>
    String(1557000000000000101n + BigInt(index)),
  );
  const settings: Record<string, string> = {
    FOREVER_RAIDS_ENABLED: "true",
    FOREVER_RAIDS_ACCESS_MODE: "members",
    FOREVER_RAIDS_PILOT_DISCORD_IDS: ids.join(","),
    FOREVER_RAIDS_DISCORD_ENABLED: "true",
    FOREVER_RAIDS_NATIVE_ENABLED: "true",
    DISCORD_GUILD_ID: config.guildId,
    DISCORD_APPLICATION_ID: config.applicationId,
    DISCORD_BOT_TOKEN: "synthetic-followup-token",
    COMMUNITY_AUTH_SECRET: "synthetic-followup-session-secret-only",
    FOREVER_RAIDS_DISCORD_CHANNEL_ID: "1557000000000000012",
    FOREVER_RAIDS_BETA_DISCORD_CHANNEL_ID: config.sourceForumId,
    FOREVER_RAIDS_BETA_DISCORD_CHANNEL_LABEL: "Synthetic upcoming raids",
    FOREVER_RAIDS_DISCORD_DESTINATIONS: "[]",
    FOREVER_RAIDS_PUBLIC_ORIGIN: "https://www.wowforeverdiscord.online",
  };
  const previous = Object.fromEntries(
    Object.keys(settings).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, settings);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (...args): Promise<Response> => {
    if (new URL(new Request(args[0], args[1]).url).hostname === "discord.com")
      throw new Error("Tests must not contact Discord");
    return originalFetch(...args);
  };
  let nextId = 1557000000000010000n;
  const snowflake = (): string => String(nextId++);
  const members: ForeverMember[] = [];
  const characters: CharacterView[] = [];
  const service = raidService(database, undefined, {
    deferDiscordPublication: true,
  });
  const createEvent = async (
    actor: MemberIdentity,
    input: EventInput,
  ): Promise<string> => service.create(actor, input);
  const roles = ["damage", "tank", "healer", "damage"] as const;
  const sent = new Map<
    string,
    { channelId: string; messageId: string; message: NativeMessage }
  >();
  const sendCounts = new Map<string, number>();
  const channels = new Map<string, string>();
  const lostReplies = new Set<string>();
  let hideRecovery = false;
  const delivery: RosterDeliveryTransport = {
    membership: async (): Promise<"member"> => "member",
    open: async (recipientId): Promise<string> => {
      if (!channels.has(recipientId)) channels.set(recipientId, snowflake());
      return channels.get(recipientId)!;
    },
    send: async (channelId, message, nonce): Promise<string> => {
      sendCounts.set(nonce, (sendCounts.get(nonce) || 0) + 1);
      const messageId = snowflake();
      sent.set(nonce, {
        channelId,
        messageId,
        message: nativeMessageSchema.parse(message),
      });
      if (lostReplies.delete(nonce))
        throw new Error("Synthetic lost send response");
      return messageId;
    },
    find: async (channelId, nonce): Promise<string | null> =>
      hideRecovery
        ? null
        : sent.get(nonce)?.channelId === channelId
          ? sent.get(nonce)!.messageId
          : null,
    edit: async (): Promise<void> => {
      throw new Error("Unexpected invitation edit");
    },
  };
  const responses = new Map<string, NativeMessage>();
  const worker: NativeWorkerTransport = {
    membership: delivery.membership,
    respond: async (token, message): Promise<void> => {
      responses.set(token, message);
    },
  };
  async function completedRaid(): Promise<ForeverRaidEvent> {
    const source = await database.foreverRaidEvent.create({
      data: {
        requestKey: randomUUID(),
        requestHash: "a".repeat(64),
        organizerId: members[0].id,
        audience: ids,
        title: "Synthetic semi-hardcore run",
        game: "forever",
        eventType: "raid",
        raidName: "Barrow Deeps",
        region: "EU",
        faction: "Alliance",
        ruleset: "PvP",
        description: "MS > OS. Previous raid rules.",
        leaderName: "DJ",
        assistantName: "Psy",
        startsAt: new Date(Date.now() - 3 * 3600000),
        endsAt: new Date(Date.now() - 3600000),
        signupClosesAt: new Date(Date.now() - 3 * 3600000 - 900000),
        reservesCloseAt: new Date(Date.now() - 3 * 3600000 - 1800000),
        capacity: 10,
        roleCaps: { tank: 2, healer: 2, damage: 6 },
        admission: "open",
        status: "finished",
        reserveLimit: 0,
        allowDuplicates: false,
        hardReserves: [],
      },
    });
    const postId = snowflake();
    await database.foreverRaidDiscordPost.create({
      data: {
        eventId: source.id,
        guildId: config.guildId,
        channelId: postId,
        messageId: postId,
        origin: settings.FOREVER_RAIDS_PUBLIC_ORIGIN,
        visibility: "community",
        confirmedAt: new Date(),
        approvedAt: new Date(),
        approvedBy: members[0].discordId,
        desiredVersion: 1,
        deliveredVersion: 1,
        status: "sent",
      },
    });
    const snapshot = resultSnapshotSchema.parse({
      outcome: "full_clear",
      completedAt: new Date().toISOString(),
      finalBoss: "Final guardian",
      recap: "Clean run",
      logsUrl: "",
      image: { key: "synthetic.webp", sha256: "b".repeat(64), size: 100 },
      event: {
        title: source.title,
        raidName: source.raidName,
        game: "forever",
        leader: "DJ",
        assistant: "Psy",
        capacity: 10,
        startsAt: source.startsAt.toISOString(),
        discordUrl: `https://discord.com/channels/${config.guildId}/${postId}/${postId}`,
      },
    });
    await database.foreverRaidResult.create({
      data: {
        eventId: source.id,
        draft: snapshot,
        published: snapshot,
        status: "sent",
        publishedVersion: 1,
        deliveredVersion: 1,
      },
    });
    const publication = await database.foreverRaidRosterPublication.create({
      data: {
        eventId: source.id,
        actorId: members[0].id,
        requestKey: randomUUID(),
        requestHash: "a".repeat(64),
        deadline: source.signupClosesAt,
        preparation: defaultPreparation(source.raidName, source.game),
        roster: [],
      },
    });
    for (let index = 0; index < 4; index++) {
      const { id: characterId, ...character } = characters[index];
      const signup = await database.foreverRaidSignup.create({
        data: {
          eventId: source.id,
          memberId: members[index].id,
          characterId,
          character: storedCharacterSchema.parse(character),
          role: roles[index],
          status: "accepted",
          partyIndex: 0,
          slotIndex: index,
          reserves: [],
          rosterDirectMessages: index !== 2,
          policyChecksum: eventPolicyChecksum({
            requestHash: source.requestHash,
            policyRevision: source.policyRevision,
            catalog: null,
          }),
          acknowledgedAt: new Date(),
        },
      });
      if (index === 3)
        await database.foreverRaidRosterInvitation.create({
          data: {
            eventId: source.id,
            publicationId: publication.id,
            signupId: signup.id,
            discordId: members[index].discordId,
            guildId: config.guildId,
            sourceChannelId: postId,
            sourceMessageId: postId,
            termsHash: "c".repeat(64),
            offer: {},
            state: "declined",
          },
        });
    }
    return source;
  }
  function request(source: ForeverRaidEvent) {
    return {
      sourceVersion: source.version,
      title: "Next semi-hardcore run",
      localStart: nextWeeklyRaidStart(
        source.startsAt.toISOString(),
        source.region,
      ),
      confirmInvites: true,
    };
  }
  const forumThreads = new Map<
    string,
    {
      id: string;
      guild_id: string;
      parent_id: string;
      owner_id: string;
      type: 11;
      name: string;
      message: unknown;
    }
  >();
  let forumCreates = 0,
    loseForumResponse = false,
    hideForumRecovery = false,
    forumPermissions = true;
  const forumFetch: typeof fetch = async (input, init): Promise<Response> => {
    const request = new Request(input, init);
    const path = new URL(request.url).pathname.replace("/api/v10", "");
    let body: unknown;
    if (path === "/users/@me") body = { id: config.applicationId, bot: true };
    else if (path === `/guilds/${config.guildId}`)
      body = { id: config.guildId, name: "Synthetic guild", owner_id: ids[0] };
    else if (path === `/guilds/${config.guildId}/roles`)
      body = [
        {
          id: config.guildId,
          name: "everyone",
          position: 0,
          permissions: forumPermissions ? "8" : "0",
          managed: false,
          mentionable: false,
        },
      ];
    else if (path.startsWith(`/guilds/${config.guildId}/members/`))
      body = {
        user: {
          id: path.split("/").at(-1),
          bot: path.endsWith(config.applicationId),
        },
        roles: [],
      };
    else if (path === `/channels/${config.sourceForumId}`)
      body = {
        id: config.sourceForumId,
        guild_id: config.guildId,
        type: 15,
        name: "Upcoming raids",
        position: 0,
        parent_id: null,
        permission_overwrites: [],
        available_tags: [],
      };
    else if (
      path === `/channels/${config.sourceForumId}/threads` &&
      request.method === "POST"
    ) {
      const posted = z
        .object({ name: z.string(), message: z.unknown() })
        .parse(await request.json());
      const id = snowflake();
      const thread = {
        id,
        guild_id: config.guildId,
        parent_id: config.sourceForumId,
        owner_id: config.applicationId,
        type: 11 as const,
        name: posted.name,
        message: posted.message,
      };
      forumThreads.set(id, thread);
      forumCreates++;
      if (loseForumResponse) {
        loseForumResponse = false;
        throw new Error("Synthetic lost forum response");
      }
      body = thread;
    } else if (path === `/guilds/${config.guildId}/threads/active`)
      body = { threads: hideForumRecovery ? [] : [...forumThreads.values()] };
    else if (
      path === `/channels/${config.sourceForumId}/threads/archived/public`
    )
      body = { threads: [] };
    else {
      const matched = /^\/channels\/(\d+)\/messages\/(\d+)$/.exec(path);
      assert(
        matched && matched[1] === matched[2],
        `Unexpected fake Discord route: ${path}`,
      );
      const thread = forumThreads.get(matched[1]);
      assert(thread);
      body = {
        ...z.record(z.string(), z.unknown()).parse(thread.message),
        id: thread.id,
        channel_id: thread.id,
        author: { id: config.applicationId, bot: true },
      };
    }
    return Response.json(body);
  };
  const publication = (): ReturnType<typeof followupDiscord> =>
    followupDiscord(config, forumFetch);
  async function publishTarget(eventId: string): Promise<void> {
    const before = forumCreates;
    const results = await Promise.all([
      publishRaidFollowup(database, publication(), config),
      publishRaidFollowup(database, publication(), config),
    ]);
    assert.equal(
      results.reduce((sum, count) => sum + count, 0),
      1,
    );
    const post = await database.foreverRaidDiscordPost.findUniqueOrThrow({
      where: { eventId },
    });
    assert.equal(forumCreates, before + 1);
    assert.equal(post.channelId, post.messageId);
    assert.notEqual(post.channelId, config.sourceForumId);
    assert(forumThreads.has(post.channelId));
    assert(post.approvedAt);
  }
  async function nextRun(): Promise<{
    source: ForeverRaidEvent;
    eventId: string;
    runId: string;
  }> {
    const source = await completedRaid();
    const view = await createRaidFollowup(
      members[0],
      source.id,
      request(source),
      database,
      config,
    );
    assert(view.run?.eventId);
    assert.equal(
      await database.foreverRaidDiscordPost.count({
        where: { eventId: view.run.eventId },
      }),
      0,
    );
    await publishTarget(view.run.eventId);
    return { source, eventId: view.run.eventId, runId: view.run.id };
  }
  async function invitation(
    runId: string,
    index = 1,
  ): Promise<ForeverRaidFollowupInvitation> {
    return database.foreverRaidFollowupInvitation.findUniqueOrThrow({
      where: {
        followupId_memberId: { followupId: runId, memberId: members[index].id },
      },
    });
  }
  function click(
    invite: ForeverRaidFollowupInvitation,
    choice: "join" | "decline" = "join",
  ) {
    const id = snowflake();
    assert(invite.channelId && invite.messageId);
    return {
      id,
      token: `next-test-${id}`,
      type: 3 as const,
      application_id: config.applicationId,
      channel_id: invite.channelId,
      user: { id: invite.discordId },
      message: {
        id: invite.messageId,
        author: { id: config.applicationId, bot: true as const },
      },
      data: { custom_id: `rnext:${invite.id}:${choice}`, component_type: 2 },
    };
  }
  try {
    for (const name of (await readdir("prisma/migrations"))
      .filter(
        (name) =>
          name.endsWith(".sql") &&
          (name.startsWith("001_") ||
            (Number(name.slice(0, 3)) >= 14 &&
              Number(name.slice(0, 3)) <= 32) ||
            [35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45].includes(Number(name.slice(0, 3)))),
      )
      .sort())
      await pool.query(await readFile(`prisma/migrations/${name}`, "utf8"));
    const specs = [
      { name: "Followup Leader", className: "Warrior", specialization: "Fury" },
      {
        name: "Followup Tank",
        className: "Warrior",
        specialization: "Protection",
      },
      { name: "Followup Healer", className: "Priest", specialization: "Holy" },
      { name: "Declined Rogue", className: "Rogue", specialization: "Combat" },
      {
        name: "Other Player",
        className: "Paladin",
        specialization: "Retribution",
      },
    ];
    for (let index = 0; index < ids.length; index++) {
      const member = await database.foreverMember.create({
        data: { discordId: ids[index], displayName: specs[index].name },
      });
      members.push(member);
      characters.push(
        await service.addCharacter(member, {
          ...specs[index],
          region: "EU",
          faction: "Alliance",
          ruleset: "PvP",
        }),
      );
    }
    const source = await completedRaid();
    await context.test(
      "only a completed full-clear organizer can schedule the next run",
      async () => {
        await assert.rejects(
          getRaidFollowup(members[4], source.id, database, config),
          /organizer/,
        );
        await database.foreverRaidEvent.update({
          where: { id: source.id },
          data: { status: "open" },
        });
        await assert.rejects(
          createRaidFollowup(
            members[0],
            source.id,
            request(source),
            database,
            config,
            createEvent,
          ),
          /full clear/,
        );
        assert.equal(await database.foreverRaidFollowup.count(), 0);
        await database.foreverRaidEvent.update({
          where: { id: source.id },
          data: { status: "finished" },
        });
      },
    );
    let runId = "",
      eventId = "";
    await context.test(
      "interruption and simultaneous retries create one run and preserve DM preferences",
      async () => {
        await assert.rejects(
          createRaidFollowup(
            members[0],
            source.id,
            request(source),
            database,
            config,
            async (actor, input): Promise<string> => {
              await createEvent(actor, input);
              throw new Error("Synthetic interruption");
            },
          ),
          /Synthetic interruption/,
        );
        const row = await database.foreverRaidFollowup.findUniqueOrThrow({
          where: { sourceEventId: source.id },
        });
        assert.equal(row.targetEventId, null);
        assert.equal(
          await database.foreverRaidEvent.count({
            where: { requestKey: row.id },
          }),
          1,
        );
        const [first, second] = await Promise.all(
          [0, 1].map(() =>
            createRaidFollowup(
              members[0],
              source.id,
              request(source),
              database,
              config,
              createEvent,
            ),
          ),
        );
        assert(first.run?.eventId && second.run);
        assert.equal(first.run.eventId, second.run.eventId);
        assert.equal(first.eligiblePlayers, 3);
        assert.equal(first.run.recipients.length, 3);
        assert.equal(
          first.run.recipients.filter((row) => row.delivery === "skipped")
            .length,
          1,
        );
        assert.equal(await database.foreverRaidFollowup.count(), 1);
        runId = first.run.id;
        eventId = first.run.eventId;
        await assert.rejects(
          createRaidFollowup(
            members[0],
            source.id,
            { ...request(source), localStart: "2035-01-01T20:00" },
            database,
            config,
            createEvent,
          ),
          /already being scheduled/,
        );
      },
    );
    await context.test(
      "invitations wait for a published signup and send once",
      async () => {
        await runRaidFollowupInvitations(database, delivery);
        assert.equal(sent.size, 0);
        await publishTarget(eventId);
        await database.foreverRaidFollowupInvitation.updateMany({
          where: { followupId: runId },
          data: { nextAttemptAt: new Date(0) },
        });
        await runRaidFollowupInvitations(database, delivery);
        assert.equal(sent.size, 2);
        assert.equal((await invitation(runId)).deliveryStatus, "sent");
      },
    );
    await context.test(
      "foreign accounts and copied message IDs cannot use a private invitation",
      async () => {
        const input = click(await invitation(runId));
        await assert.rejects(
          followupInteraction(
            { ...input, user: { id: members[4].discordId } },
            database,
          ),
          /original next-raid/,
        );
        await assert.rejects(
          followupInteraction(
            { ...input, message: { ...input.message, id: snowflake() } },
            database,
          ),
          /original next-raid/,
        );
        assert.equal(await database.foreverRaidNativeWork.count(), 0);
      },
    );
    await context.test(
      "native queue quick-signs up the saved character once without changing the old roster",
      async () => {
        const input = click(await invitation(runId));
        assert.deepEqual(await followupInteraction(input, database), {
          type: 6,
        });
        assert.deepEqual(await followupInteraction(input, database), {
          type: 6,
        });
        assert.equal(await database.foreverRaidNativeWork.count(), 1);
        await runNativeRaidWork(database, worker);
        assert.match(responses.get(input.token)!.content, /signed up/);
        const saved = await database.foreverRaidSignup.findUniqueOrThrow({
          where: { eventId_memberId: { eventId, memberId: members[1].id } },
        });
        assert.equal(saved.characterId, characters[1].id);
        assert.equal(saved.role, "tank");
        assert.equal(saved.status, "registered");
        assert.equal((await invitation(runId)).state, "signed_up");
        const version = (await service.get(members[0], eventId)).version;
        const repeated = click(await invitation(runId));
        await followupInteraction(repeated, database);
        await runNativeRaidWork(database, worker);
        assert.equal((await service.get(members[0], eventId)).version, version);
        assert.equal(
          await database.foreverRaidSignup.count({
            where: { eventId: source.id, status: "accepted" },
          }),
          4,
        );
      },
    );
    await context.test(
      "a signup already made on the website keeps its chosen character and role",
      async () => {
        const alternate = await service.addCharacter(members[0], {
          name: "Alternate Priest",
          className: "Priest",
          specialization: "Holy",
          region: "EU",
          faction: "Alliance",
          ruleset: "PvP",
        });
        await service.signup(members[0], eventId, {
          characterId: alternate.id,
          specialization: "Holy",
          role: "healer",
          acknowledge: true,
        });
        const input = click(await invitation(runId, 0));
        await followupInteraction(input, database);
        await runNativeRaidWork(database, worker);
        const saved = await database.foreverRaidSignup.findUniqueOrThrow({
          where: { eventId_memberId: { eventId, memberId: members[0].id } },
        });
        assert.equal(saved.characterId, alternate.id);
        assert.equal(saved.role, "healer");
      },
    );
    await context.test(
      "No thanks dismisses the invitation without creating a signup",
      async () => {
        const next = await nextRun();
        await runRaidFollowupInvitations(database, delivery);
        const input = click(await invitation(next.runId), "decline");
        await followupInteraction(input, database);
        await runNativeRaidWork(database, worker);
        assert.equal((await invitation(next.runId)).state, "declined");
        assert.equal(
          await database.foreverRaidSignup.count({
            where: { eventId: next.eventId },
          }),
          0,
        );
      },
    );
    await context.test(
      "blocked membership is visible and retry does not resubmit uncertain messages",
      async () => {
        const next = await nextRun();
        await runRaidFollowupInvitations(database, {
          ...delivery,
          membership: async (id): Promise<"member" | "not_member"> =>
            id === members[1].discordId ? "not_member" : "member",
        });
        assert.equal((await invitation(next.runId)).deliveryStatus, "blocked");
        const ownerInvite = await invitation(next.runId, 0);
        await database.foreverRaidFollowupInvitation.update({
          where: { id: ownerInvite.id },
          data: { deliveryStatus: "uncertain" },
        });
        await retryRaidFollowupInvitations(
          members[0],
          next.source.id,
          database,
        );
        assert.equal((await invitation(next.runId)).deliveryStatus, "pending");
        assert.equal(
          (await invitation(next.runId, 0)).deliveryStatus,
          "uncertain",
        );
        await runRaidFollowupInvitations(database, delivery);
      },
    );
    await context.test(
      "lost send responses reconcile without duplicates and retain the original offered terms",
      async () => {
        const next = await nextRun();
        const invite = await invitation(next.runId);
        lostReplies.add(invite.nonce);
        await runRaidFollowupInvitations(database, delivery);
        const unknown = await invitation(next.runId);
        assert.equal(unknown.deliveryStatus, "uncertain");
        await database.foreverRaidFollowupInvitation.update({
          where: { id: invite.id },
          data: { nextAttemptAt: new Date(0) },
        });
        await deliverRaidFollowupInvitation(database, {
          ...delivery,
          find: async (): Promise<null> => {
            throw new Error("Synthetic recovery lookup failure");
          },
        });
        assert.equal(
          (await invitation(next.runId)).deliveryStatus,
          "uncertain",
        );
        hideRecovery = true;
        await database.foreverRaidFollowupInvitation.update({
          where: { id: invite.id },
          data: { nextAttemptAt: new Date(0) },
        });
        await deliverRaidFollowupInvitation(database, delivery);
        assert.equal(sendCounts.get(invite.nonce), 1);
        hideRecovery = false;
        await database.foreverRaidEvent.update({
          where: { id: next.eventId },
          data: { title: "Changed next raid" },
        });
        await database.foreverRaidFollowupInvitation.update({
          where: { id: invite.id },
          data: { nextAttemptAt: new Date(0) },
        });
        await deliverRaidFollowupInvitation(database, delivery);
        assert.equal((await invitation(next.runId)).deliveryStatus, "pending");
        await database.foreverRaidDiscordPost.update({
          where: { eventId: next.eventId },
          data: {
            approvedAt: new Date(),
            approvedBy: members[0].discordId,
            status: "sent",
          },
        });
        await database.foreverRaidFollowupInvitation.update({
          where: { id: invite.id },
          data: { nextAttemptAt: new Date(0) },
        });
        await deliverRaidFollowupInvitation(database, delivery);
        const recovered = await invitation(next.runId);
        assert.equal(recovered.deliveryStatus, "sent");
        assert.equal(recovered.termsHash, unknown.termsHash);
        const input = click(recovered);
        await followupInteraction(input, database);
        await runNativeRaidWork(database, worker);
        assert.match(responses.get(input.token)!.content, /details changed/);
        assert.equal(
          await database.foreverRaidSignup.count({
            where: { eventId: next.eventId },
          }),
          0,
        );
      },
    );
    await context.test(
      "closed signups cancel pending invitations without sending DMs",
      async () => {
        const next = await nextRun();
        const beforeCount = sent.size;
        await database.foreverRaidEvent.update({
          where: { id: next.eventId },
          data: { signupClosesAt: new Date(0) },
        });
        await runRaidFollowupInvitations(database, delivery);
        assert.equal(sent.size, beforeCount);
        assert.equal(
          (await invitation(next.runId)).deliveryStatus,
          "cancelled",
        );
      },
    );
    await context.test(
      "lost forum responses reconcile into the real child thread without duplicate posts",
      async () => {
        const source = await completedRaid();
        const view = await createRaidFollowup(
          members[0],
          source.id,
          request(source),
          database,
          config,
        );
        assert(view.run?.eventId);
        const id = view.run.id,
          targetId = view.run.eventId,
          before = forumCreates;
        loseForumResponse = true;
        await publishRaidFollowup(database, publication(), config);
        assert.equal(
          (
            await database.foreverRaidFollowup.findUniqueOrThrow({
              where: { id },
            })
          ).publicationStatus,
          "uncertain",
        );
        assert.equal(forumCreates, before + 1);
        assert.equal(
          await database.foreverRaidDiscordPost.count({
            where: { eventId: targetId },
          }),
          0,
        );
        const due = async (): Promise<void> => {
          await database.foreverRaidFollowup.update({
            where: { id },
            data: { publicationNextAttemptAt: new Date(0) },
          });
        };
        hideForumRecovery = true;
        await due();
        await publishRaidFollowup(database, publication(), config);
        assert.equal(forumCreates, before + 1);
        assert.equal(
          (
            await database.foreverRaidFollowup.findUniqueOrThrow({
              where: { id },
            })
          ).publicationStatus,
          "uncertain",
        );
        forumPermissions = false;
        await due();
        await publishRaidFollowup(database, publication(), config);
        assert.equal(
          (
            await database.foreverRaidFollowup.findUniqueOrThrow({
              where: { id },
            })
          ).publicationError,
          "create_started",
        );
        forumPermissions = true;
        hideForumRecovery = false;
        await due();
        await publishRaidFollowup(database, publication(), config);
        const post = await database.foreverRaidDiscordPost.findUniqueOrThrow({
          where: { eventId: targetId },
        });
        assert.equal(post.channelId, post.messageId);
        assert(post.approvedAt);
        assert.equal(
          (
            await database.foreverRaidFollowup.findUniqueOrThrow({
              where: { id },
            })
          ).publicationStatus,
          "sent",
        );
        assert.equal(forumCreates, before + 1);
      },
    );
    await context.test(
      "forbidden forum publishing blocks invitations and can safely be retried",
      async () => {
        const source = await completedRaid();
        const view = await createRaidFollowup(
          members[0],
          source.id,
          request(source),
          database,
          config,
        );
        assert(view.run?.eventId);
        const before = forumCreates;
        forumPermissions = false;
        await publishRaidFollowup(database, publication(), config);
        assert.equal(
          (
            await database.foreverRaidFollowup.findUniqueOrThrow({
              where: { id: view.run.id },
            })
          ).publicationStatus,
          "blocked",
        );
        assert.equal(forumCreates, before);
        assert.equal(
          await database.foreverRaidDiscordPost.count({
            where: { eventId: view.run.eventId },
          }),
          0,
        );
        await retryRaidFollowupInvitations(members[0], source.id, database);
        forumPermissions = true;
        await publishTarget(view.run.eventId);
      },
    );
    await context.test(
      "editing the target while Discord publishes cannot approve unseen terms",
      async () => {
        const source = await completedRaid();
        const view = await createRaidFollowup(
          members[0],
          source.id,
          request(source),
          database,
          config,
        );
        assert(view.run?.eventId);
        const eventId = view.run.eventId;
        const transport = publication();
        await publishRaidFollowup(
          database,
          {
            ...transport,
            create: async (event): Promise<string> => {
              const threadId = await transport.create(event);
              await database.foreverRaidEvent.update({
                where: { id: eventId },
                data: {
                  title: "Edited while publishing",
                  version: { increment: 1 },
                },
              });
              return threadId;
            },
          },
          config,
        );
        const post = await database.foreverRaidDiscordPost.findUniqueOrThrow({
          where: { eventId },
        });
        assert.equal(post.approvedAt, null);
        assert.equal(post.approvedBy, null);
        assert(post.desiredVersion > post.deliveredVersion);
        const invites = await database.foreverRaidFollowupInvitation.findMany({
          where: { followupId: view.run.id },
        });
        assert(invites.every((row) => row.messageId === null));
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await database.$disconnect();
    await pool.end();
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.end();
  }
});
