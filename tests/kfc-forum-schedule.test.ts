import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { kfcApplicationId, kfcGuildId } from "../content/kfc-community";
import { forumGuide, raidForumGuideTitle } from "../content/kfc-raiding";
import {
  raidingConfigSchema,
  raidingStateSchema,
  type MessagePayload,
  type RaidSession,
  type RaidingRequest,
} from "../lib/kfc-raiding/contracts";
import {
  forumSchedulePanel,
  syncForumSchedule,
} from "../lib/kfc-raiding/forum-schedule";
import { RaidingStore } from "../lib/kfc-raiding/storage";
import type { RaidingClient } from "../lib/kfc-raiding/transport";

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
});
const now = new Date("2026-12-06T10:00:00Z");
function session(
  key: string,
  startsAt: string,
  changes: Partial<RaidSession> = {},
): RaidSession {
  return {
    key,
    game: "forever",
    title: key,
    activity: "Barrow Deeps",
    eventType: "raid",
    startsAt,
    endsAt: new Date(Date.parse(startsAt) + 7200000).toISOString(),
    status: "open",
    signupUrl: "https://www.wowforeverdiscord.online/raids/test",
    sourceGuildId: kfcGuildId,
    sourceChannelId: id(80),
    sourceMessageId: id(81),
    host: "DJ",
    capacity: 10,
    confirmed: 0,
    registered: 5,
    source: "managed",
    ...changes,
  };
}
const sessions = [
  session("Dec 15", "2026-12-15T12:00:00Z"),
  session("Dec 11 evening", "2026-12-11T19:00:00Z"),
  session("Dec 10 Psy", "2026-12-10T19:00:00Z"),
  session("Dec 11 morning", "2026-12-11T10:00:00Z"),
  session("Dec 10 DJ", "2026-12-10T19:00:00Z"),
];

test("the pinned index orders raid starts, including moved raids, independently of creation or input order", () => {
  const before = structuredClone(sessions);
  const payload = forumSchedulePanel("forever", sessions, config, now, now);
  const description = payload.embeds[0].description!;
  const expected = [
    "Dec 10 DJ",
    "Dec 10 Psy",
    "Dec 11 morning",
    "Dec 11 evening",
    "Dec 15",
  ];
  for (let i = 1; i < expected.length; i++)
    assert(
      description.indexOf(expected[i - 1]) < description.indexOf(expected[i]),
    );
  assert.deepEqual(sessions, before);
  assert(payload.embeds[0].title.includes("Closest first"));
  assert(
    payload.components[0].components.some(
      (button) => button.label === "Open next raid",
    ),
  );
  assert(description.includes("discord.com/channels/"));
});

test("finished, cancelled and other-edition raids are excluded; guide and signup distinctions remain", () => {
  const payload = forumSchedulePanel(
    "forever",
    [
      ...sessions,
      session("Finished yesterday", "2026-12-05T10:00:00Z", {
        status: "finished",
      }),
      session("Cancelled run", "2026-12-07T10:00:00Z", { status: "cancelled" }),
      session("TBC only", "2026-12-07T10:00:00Z", { game: "tbc" }),
    ],
    config,
    now,
    now,
  );
  const description = payload.embeds[0].description!;
  for (const excluded of ["Finished yesterday", "Cancelled run", "TBC only"])
    assert(!description.includes(excluded));
  assert.deepEqual(payload.embeds[1], forumGuide("forever").embeds[0]);
  assert(
    description.includes("5 signed up") &&
      !description.includes("5/10 selected"),
  );
  const buttons = payload.components.flatMap((row) => row.components);
  assert(buttons.some((button) => button.label === "Signup walkthrough"));
  assert(
    !buttons.some((button) =>
      button.url.includes(config.spaces.forever.forumGuideId),
    ),
  );
  assert.deepEqual(payload.allowed_mentions, { parse: [] });
});

test("empty and delayed schedules have explicit states and retain the walkthrough", () => {
  const empty = forumSchedulePanel("tbc", [], config, now, now);
  assert(empty.embeds[0].description!.includes("No confirmed raid dates"));
  assert(
    !empty.components[0].components.some(
      (button) => button.label === "Open next raid",
    ),
  );
  assert(empty.embeds[1].title.includes("TBC"));
  const delayed = forumSchedulePanel(
    "forever",
    sessions,
    config,
    now,
    now,
    true,
  );
  assert(delayed.embeds[0].description!.includes("Schedule refresh delayed"));
});

test("long schedules stay within Discord embed and button limits", () => {
  const many = Array.from({ length: 60 }, (_, n) =>
    session(
      `${n} ${"Long raid name @everyone ".repeat(12)}`,
      new Date(now.getTime() + (n + 1) * 3600000).toISOString(),
    ),
  );
  const payload = forumSchedulePanel("forever", many, config, now, now);
  assert(payload.embeds.length <= 10);
  let total = 0;
  for (const embed of payload.embeds) {
    assert((embed.description?.length ?? 0) <= 4096);
    total +=
      embed.title.length +
      (embed.description?.length ?? 0) +
      (embed.footer?.text.length ?? 0);
  }
  assert(total <= 6000);
  assert(
    payload.components.length <= 5 &&
      payload.components.every((row) => row.components.length <= 5),
  );
  assert(!payload.embeds[0].description!.includes("@everyone"));
});

async function harness(t: TestContext): Promise<{
  store: RaidingStore;
  state: ReturnType<typeof raidingStateSchema.parse>;
  thread: {
    id: string;
    guild_id: string;
    parent_id: string;
    owner_id: string;
    type: number;
    name: string;
    flags: number;
    thread_metadata: { archived: boolean; locked: boolean };
  };
  client: RaidingClient;
  messages: MessagePayload[];
  writes: string[];
  customizeMessage(payload: MessagePayload): void;
}> {
  const root = await mkdtemp(path.join(tmpdir(), "forum-schedule-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new RaidingStore(root);
  await store.initialize();
  const state = raidingStateSchema.parse({});
  const guideId = config.spaces.forever.forumGuideId;
  const thread = {
    id: guideId,
    guild_id: kfcGuildId,
    parent_id: config.spaces.forever.forumId,
    owner_id: kfcApplicationId,
    type: 11,
    name: "Read first · How to join a raid",
    flags: 2,
    thread_metadata: { archived: false, locked: false },
  };
  let payload = forumGuide("forever");
  const writes: string[] = [],
    messages: MessagePayload[] = [];
  const request: RaidingRequest = async (
    route,
    method = "GET",
    body,
    recheck,
  ): Promise<unknown> => {
    if (method === "GET")
      return route.endsWith(`/messages/${guideId}`)
        ? {
            ...structuredClone(payload),
            id: guideId,
            channel_id: guideId,
            author: { id: kfcApplicationId, bot: true },
          }
        : structuredClone(thread);
    assert.equal(method, "PATCH");
    await recheck?.();
    writes.push(route);
    if (route.endsWith(`/messages/${guideId}`)) {
      payload = body as MessagePayload;
      messages.push(payload);
      return {
        ...structuredClone(payload),
        id: guideId,
        channel_id: guideId,
        author: { id: kfcApplicationId, bot: true },
      };
    }
    const change = body as { name?: string; archived?: boolean };
    if (change.name) thread.name = change.name;
    if (change.archived !== undefined)
      thread.thread_metadata.archived = change.archived;
    return structuredClone(thread);
  };
  const client: RaidingClient = {
    request,
    allowChannel(): void {},
    allowOwnedThread(): void {},
    allowSubscriber(): void {},
  };
  return {
    store,
    state,
    thread,
    client,
    messages,
    writes,
    customizeMessage(value): void {
      payload = value;
    },
  };
}

test("the existing pinned post updates in place, remains pinned and is idempotent", async (t) => {
  const h = await harness(t);
  await syncForumSchedule(
    "forever",
    sessions,
    config,
    h.state,
    h.store,
    h.client,
    now,
    now,
  );
  assert.equal(h.thread.name, raidForumGuideTitle);
  assert.equal(h.thread.flags, 2);
  assert.equal(h.messages.length, 1);
  const count = h.writes.length;
  await syncForumSchedule(
    "forever",
    sessions,
    config,
    h.state,
    h.store,
    h.client,
    now,
    now,
  );
  assert.equal(h.writes.length, count);
  assert((await h.store.state()).panels["forum-schedule:forever"]);
  assert(
    h.writes.every((route) =>
      route.includes(config.spaces.forever.forumGuideId),
    ),
  );
});

test("a reschedule updates the index without creating new posts or changing participation", async (t) => {
  const h = await harness(t);
  await syncForumSchedule(
    "forever",
    sessions,
    config,
    h.state,
    h.store,
    h.client,
    now,
    now,
  );
  const moved = sessions.map((raid) =>
    raid.key === "Dec 15"
      ? {
          ...raid,
          startsAt: "2026-12-09T12:00:00Z",
          endsAt: "2026-12-09T14:00:00Z",
        }
      : raid,
  );
  await syncForumSchedule(
    "forever",
    moved,
    config,
    h.state,
    h.store,
    h.client,
    now,
    now,
  );
  const description = h.messages.at(-1)!.embeds[0].description!;
  assert(description.indexOf("Dec 15") < description.indexOf("Dec 10 DJ"));
  assert.equal(h.messages.length, 2);
});

test("locked, unpinned, foreign and customized guides are held before any write", async (t) => {
  for (const scenario of [
    "locked",
    "unpinned",
    "foreign",
    "customized",
    "title",
  ] as const) {
    const h = await harness(t);
    if (scenario === "locked") h.thread.thread_metadata.locked = true;
    if (scenario === "unpinned") h.thread.flags = 0;
    if (scenario === "foreign") h.thread.parent_id = id(999);
    if (scenario === "customized")
      h.customizeMessage({
        ...forumGuide("forever"),
        content: "Moderator notes",
      });
    if (scenario === "title") h.thread.name = "Moderator title";
    await assert.rejects(
      syncForumSchedule(
        "forever",
        sessions,
        config,
        h.state,
        h.store,
        h.client,
        now,
        now,
      ),
    );
    assert.equal(h.writes.length, 0, scenario);
  }
});

test("moderator edits after adoption are preserved", async (t) => {
  const h = await harness(t);
  await syncForumSchedule(
    "forever",
    sessions,
    config,
    h.state,
    h.store,
    h.client,
    now,
    now,
  );
  h.customizeMessage({ ...h.messages[0], content: "Moderator notes" });
  const count = h.writes.length;
  await assert.rejects(
    syncForumSchedule(
      "forever",
      [],
      config,
      h.state,
      h.store,
      h.client,
      now,
      now,
    ),
  );
  assert.equal(h.writes.length, count);
});
