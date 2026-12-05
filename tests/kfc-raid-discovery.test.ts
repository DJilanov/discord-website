import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { kfcApplicationId, kfcGuildId } from "../content/kfc-community";
import { foreverOpeningRaids } from "../content/kfc-forever-opening-week";
import { sameOverwrites } from "../lib/discord-channel-experience";
import { managedSessions } from "../lib/kfc-raiding/sources";
import type { PrismaClient } from "@prisma/client";
import {
  raidingConfigSchema,
  raidingStateSchema,
  type RaidSession,
  type MessagePayload,
} from "../lib/kfc-raiding/contracts";
import {
  schedulePanel,
  sessionDiscordUrl,
} from "../lib/kfc-raiding/presentation";
import { signupSummary } from "../lib/kfc-raiding/signup-summary";
import { RaidingStore } from "../lib/kfc-raiding/storage";
import {
  raidingClient,
  type RaidingClient,
} from "../lib/kfc-raiding/transport";
import {
  deliverWeeklyRoundups,
  roundupWeek,
  weeklyRoundupPanel,
} from "../lib/kfc-raiding/weekly-roundups";

const id = (n: number): string => String(1566000000000000000n + BigInt(n));
const space = (n: number): object => ({
  categoryId: id(n),
  schedule: { channelId: id(n + 1), messageId: id(n + 2) },
  forumId: id(n + 3),
  forumGuideId: id(n + 4),
  chatId: id(n + 5),
  alertRoleId: id(n + 6),
  alerts: { channelId: id(n + 1), messageId: id(n + 7) },
  tags: {},
});
const config = raidingConfigSchema.parse({
  version: 1,
  guildId: kfcGuildId,
  applicationId: kfcApplicationId,
  hub: { channelId: id(1), messageId: id(2) },
  spaces: { forever: space(10), tbc: space(30) },
  weeklyRoundupEditions: ["forever"],
});
const now = new Date("2026-12-03T08:00:00Z");
const key = "weekly:forever:2026-11-30";
const marker = "KFC weekly raids forever:2026-11-30";

function session(changes: Partial<RaidSession> = {}): RaidSession {
  return {
    key: "managed:test",
    game: "forever",
    title: "Barrow Deeps · Morning normal · DJ",
    activity: "Barrow Deeps",
    eventType: "raid",
    startsAt: "2026-12-11T10:00:00Z",
    endsAt: "2026-12-11T12:00:00Z",
    status: "open",
    signupUrl: "https://www.wowforeverdiscord.online/raids/test",
    sourceGuildId: kfcGuildId,
    sourceChannelId: id(80),
    sourceMessageId: id(81),
    host: "DJ",
    capacity: 10,
    confirmed: 0,
    registered: 15,
    source: "managed",
    ...changes,
  };
}

async function storeFor(t: TestContext): Promise<RaidingStore> {
  const root = await mkdtemp(path.join(tmpdir(), "kfc-raid-discovery-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new RaidingStore(root);
  await store.initialize();
  return store;
}

function client(request: RaidingClient["request"]): RaidingClient {
  return {
    request,
    allowChannel(): void {},
    allowOwnedThread(): void {},
    allowSubscriber(): void {},
  };
}

test("an unselected roster leads with real interest instead of zero confirmed seats", () => {
  assert.equal(
    signupSummary(session()),
    "15 signed up · roster selection pending",
  );
  assert.equal(
    signupSummary(
      session({ confirmed: 7, registered: 3, pending: 1, bench: 2 }),
    ),
    "13 signed up · 7/10 selected · 2 on bench",
  );
});

test("permission verification ignores API ordering and catches actual policy changes", () => {
  const entries = [
    { id: id(70), type: 0 as const, allow: "66560", deny: "0" },
    { id: id(71), type: 1 as const, allow: "1024", deny: "0" },
  ];
  assert(sameOverwrites(entries, [...entries].reverse()));
  assert(!sameOverwrites(entries, [entries[0], { ...entries[1], allow: "0" }]));
  assert(!sameOverwrites(entries, [entries[0]]));
});

test("managed schedules use the named raid leader instead of a generic account label", async () => {
  const cfg = {
    ...config,
    managedNativeEvents: { cmv1111111111111111111111: id(99) },
  };
  const event = {
    id: "cmv1111111111111111111111",
    game: "forever",
    title: "Hyjal · Normal · Psy",
    raidName: "Hyjal",
    eventType: "raid",
    status: "open",
    startsAt: new Date("2026-12-13T19:00:00Z"),
    endsAt: new Date("2026-12-13T21:00:00Z"),
    capacity: 20,
    organizer: { displayName: "Community member" },
    leaderName: "Psyrogue",
    signups: [],
    discordPost: {
      channelId: id(80),
      messageId: id(81),
      guildId: kfcGuildId,
      visibility: "community",
      confirmedAt: new Date(),
      approvedAt: new Date(),
    },
  };
  const database = {
    foreverRaidEvent: { findMany: async (): Promise<unknown[]> => [event] },
  } as unknown as Pick<PrismaClient, "foreverRaidEvent">;
  assert.equal((await managedSessions(database, cfg, now))[0].host, "Psyrogue");
  event.leaderName = " ";
  assert.equal(
    (await managedSessions(database, cfg, now))[0].host,
    "Community member",
  );
});

test("full, locked, empty and unknown rosters do not invent available seats", () => {
  assert.equal(
    signupSummary(session({ confirmed: 10, registered: 3, bench: 2 })),
    "15 signed up · roster full (10/10 selected) · 2 on bench",
  );
  assert.match(signupSummary(session({ status: "locked" })), /roster locked/);
  assert.equal(
    signupSummary(session({ registered: 0 })),
    "No signups yet · 10-player raid",
  );
  assert.equal(
    signupSummary(session({ confirmed: null, registered: null })),
    "View signup",
  );
});

test("the overview highlights the next raid and two following runs in date order", () => {
  const sources = Array.from({ length: 5 }, (_, i) =>
    session({
      key: `raid:${i}`,
      startsAt: `2026-12-${String(10 + i).padStart(2, "0")}T10:00:00Z`,
      endsAt: `2026-12-${String(10 + i).padStart(2, "0")}T12:00:00Z`,
      title: `Raid ${i}`,
    }),
  );
  const payload = schedulePanel(
    "forever",
    [...sources].reverse(),
    config,
    now,
    now,
  );
  const text = payload.embeds[0].description!;
  assert(text.indexOf("NEXT RAID") < text.indexOf("Raid 0"));
  assert(text.indexOf("COMING UP NEXT") < text.indexOf("Raid 1"));
  assert(text.indexOf("Raid 2") < text.indexOf("ALSO SCHEDULED"));
  assert(text.indexOf("ALSO SCHEDULED") < text.indexOf("Raid 3"));
  assert.equal(
    payload.components[0].components[0].url,
    sessionDiscordUrl(sources[0]),
  );
  assert.match(text, /15 signed up/);
  assert.doesNotMatch(text, /0\/10 confirmed/);
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
});

test("schedule descriptions already match Discord's edge-whitespace normalization", () => {
  for (const game of ["forever", "tbc"] as const)
    for (const sources of [[], [session({ game })]])
      for (const embed of schedulePanel(game, sources, config, now, now).embeds)
        assert.equal(embed.description, embed.description?.trim());
});

test("the ninth opening-week raid is visible in both the schedule and weekly roundup", (): void => {
  const sources = foreverOpeningRaids.map((raid): RaidSession =>
    session({
      key: raid.key,
      title: raid.title,
      startsAt: new Date(`${raid.localStart}+01:00`).toISOString(),
      endsAt: new Date(
        Date.parse(`${raid.localStart}+01:00`) + raid.durationMinutes * 60000,
      ).toISOString(),
    }),
  );
  const board = schedulePanel("forever", sources, config, now, now);
  const weekly = weeklyRoundupPanel(
    "forever",
    sources,
    config,
    raidingStateSchema.parse({}),
    marker,
  );
  for (const payload of [board, weekly]) {
    const text = payload.embeds[0].description!;
    assert.match(text, /Barrow Deeps · Daytime normal · DJ/);
    assert.equal([...text.matchAll(/\]\(https:\/\/discord\.com\//g)].length, 9);
    assert(text.length <= 4096);
  }
});

test("long escaped titles and rosters fit Discord embed and button budgets", () => {
  const sources = Array.from({ length: 14 }, (_, i) =>
    session({
      key: `raid:${i}`,
      title: "@everyone_[😀]".repeat(30),
      host: "@everyone_[😀]".repeat(30),
      confirmed: 999999999,
      registered: 999999999,
      pending: 999999999,
      bench: 999999999,
      capacity: 999999999,
      eventType: i > 11 ? "questing" : "raid",
    }),
  );
  const payload = schedulePanel("forever", sources, config, now, now);
  let total = 0;
  for (const embed of payload.embeds) {
    assert((embed.description?.length ?? 0) <= 4096);
    total +=
      embed.title.length +
      (embed.description?.length ?? 0) +
      (embed.footer?.text.length ?? 0);
  }
  assert(total <= 6000);
  assert(payload.components.every((row) => row.components.length <= 5));
  assert(!JSON.stringify(payload).includes("@everyone"));
  const weekly = weeklyRoundupPanel(
    "forever",
    sources,
    config,
    raidingStateSchema.parse({}),
    marker,
  );
  assert(weekly.embeds[0].description!.length <= 4096);
});

test("weekly receipts use Berlin Mondays across DST and year boundaries", () => {
  for (const [timestamp, expected] of [
    ["2026-12-07T16:59:00Z", null],
    ["2026-12-07T17:00:00Z", "2026-12-07"],
    ["2026-12-08T01:00:00Z", "2026-12-07"],
    ["2026-07-06T15:59:00Z", null],
    ["2026-07-06T16:00:00Z", "2026-07-06"],
    ["2027-01-01T10:00:00Z", "2026-12-28"],
    ["2026-12-06T23:01:00Z", null],
  ] as const)
    assert.equal(roundupWeek(new Date(timestamp), 18), expected, timestamp);
});

test("weekly announcements are explicitly enabled per edition", () => {
  assert.deepEqual(
    raidingConfigSchema.parse({ ...config, weeklyRoundupEditions: undefined })
      .weeklyRoundupEditions,
    [],
  );
  assert(
    !raidingConfigSchema.safeParse({
      ...config,
      weeklyRoundupEditions: ["retail"],
    }).success,
  );
});

test("one non-pinging weekly roundup survives reloads and ordinary roster edits", async (t) => {
  const store = await storeFor(t);
  let state = raidingStateSchema.parse({});
  let posts = 0;
  const api = client(async (route, method, body): Promise<unknown> => {
    assert.equal(route, `/channels/${config.spaces.forever.chatId}/messages`);
    assert.equal(method, "POST");
    assert.equal((await store.state()).digests[key]?.status, "creating");
    const payload = body as MessagePayload;
    assert.deepEqual(payload.allowed_mentions, { parse: [] });
    assert.equal(payload.content, "");
    assert(!JSON.stringify(payload).includes("@everyone"));
    assert(
      payload.embeds[0].description?.includes(sessionDiscordUrl(session())),
    );
    posts++;
    return {
      id: id(90),
      channel_id: config.spaces.forever.chatId,
      author: { id: kfcApplicationId, bot: true },
    };
  });
  await deliverWeeklyRoundups([session()], config, state, store, api, now);
  state = await store.state();
  await deliverWeeklyRoundups(
    [session({ registered: 18 })],
    config,
    state,
    store,
    api,
    new Date("2026-12-04T10:00:00Z"),
  );
  assert.equal(posts, 1);
  assert.equal(state.digests[key].status, "sent");
});

test("empty, cancelled, finished, started, distant and other-edition sessions create no roundup", async (t) => {
  const store = await storeFor(t);
  const state = raidingStateSchema.parse({});
  const api = client(async (): Promise<never> => {
    throw new Error("No Discord request expected");
  });
  await deliverWeeklyRoundups(
    [
      session({ status: "cancelled" }),
      session({ status: "finished" }),
      session({ startsAt: "2026-12-03T07:00:00Z" }),
      session({ startsAt: "2026-12-20T10:00:00Z" }),
      session({ game: "tbc" }),
      session({ eventType: "questing" }),
    ],
    config,
    state,
    store,
    api,
    now,
  );
  assert.equal(state.digests[key], undefined);
  await deliverWeeklyRoundups(
    [session()],
    { ...config, weeklyRoundupEditions: [] },
    state,
    store,
    api,
    now,
  );
});

test("a lost POST response is reconciled after restart without another POST", async (t) => {
  const store = await storeFor(t);
  let state = raidingStateSchema.parse({});
  let posts = 0;
  const api = client(async (_route, method): Promise<unknown> => {
    if (method === "POST") {
      posts++;
      throw new Error("Connection lost after delivery");
    }
    return [
      {
        id: id(90),
        channel_id: config.spaces.forever.chatId,
        author: { id: kfcApplicationId, bot: true },
        embeds: [{ footer: { text: marker } }],
      },
    ];
  });
  await assert.rejects(
    deliverWeeklyRoundups([session()], config, state, store, api, now),
    /Connection lost/,
  );
  state = await store.state();
  assert.equal(state.digests[key].status, "creating");
  await deliverWeeklyRoundups([session()], config, state, store, api, now);
  assert.equal(posts, 1);
  assert.deepEqual(state.digests[key], { status: "sent", messageId: id(90) });
});

test("missing or ambiguous delivery evidence is held instead of reposted", async (t) => {
  const store = await storeFor(t);
  for (const count of [0, 2]) {
    const state = raidingStateSchema.parse({
      digests: { [key]: { status: "creating" } },
    });
    const api = client(async (_route, method): Promise<unknown> => {
      assert.equal(method, undefined);
      return Array.from({ length: count }, (_, i) => ({
        id: id(90 + i),
        channel_id: config.spaces.forever.chatId,
        author: { id: kfcApplicationId, bot: true },
        embeds: [{ footer: { text: marker } }],
      }));
    });
    await deliverWeeklyRoundups([session()], config, state, store, api, now);
    assert.equal(state.digests[key].status, "held");
    await deliverWeeklyRoundups(
      [session()],
      config,
      state,
      store,
      client(async (): Promise<never> => {
        throw new Error("Held receipts must not retry");
      }),
      now,
    );
  }
});

test("the next Berlin week permits one new roundup", async (t) => {
  const store = await storeFor(t);
  const state = raidingStateSchema.parse({
    digests: { [key]: { status: "sent", messageId: id(90) } },
  });
  let posts = 0;
  const api = client(async (): Promise<unknown> => {
    posts++;
    return {
      id: id(91),
      channel_id: config.spaces.forever.chatId,
      author: { id: kfcApplicationId, bot: true },
    };
  });
  await deliverWeeklyRoundups(
    [session()],
    config,
    state,
    store,
    api,
    new Date("2026-12-07T17:00:00Z"),
  );
  assert.equal(posts, 1);
  assert.equal(state.digests["weekly:forever:2026-12-07"].status, "sent");
});

test("transport permits only enabled roundup destinations and never role pings there", async () => {
  let requests = 0;
  const api = raidingClient(
    config,
    "x".repeat(30),
    async (): Promise<Response> => {
      requests++;
      return new Response("{}", { status: 200 });
    },
  );
  const body: MessagePayload = {
    content: "",
    embeds: [],
    components: [],
    allowed_mentions: { parse: [] },
  };
  await api.request(
    `/channels/${config.spaces.forever.chatId}/messages`,
    "POST",
    body,
  );
  await assert.rejects(
    api.request(`/channels/${config.spaces.tbc.chatId}/messages`, "POST", body),
    /outside approved scope/,
  );
  await assert.rejects(
    api.request(`/channels/${config.spaces.forever.chatId}/messages`, "POST", {
      ...body,
      allowed_mentions: {
        parse: [],
        roles: [config.spaces.forever.alertRoleId],
      },
    }),
    /Unapproved raiding mention/,
  );
  await assert.rejects(
    api.request(`/channels/${id(99)}/messages`, "POST", body),
    /outside approved scope/,
  );
  assert.equal(requests, 1);
});
