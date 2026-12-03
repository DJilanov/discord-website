import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { z } from "zod";
import { kfcApplicationId, kfcGuildId } from "../content/kfc-community";
import { deliverDigests } from "../lib/kfc-raiding/alerts";
import {
  raidingConfigSchema,
  raidingStateSchema,
  type RaidSession,
  type RaidingState,
} from "../lib/kfc-raiding/contracts";
import { schedulePanel } from "../lib/kfc-raiding/presentation";
import { RaidingStore } from "../lib/kfc-raiding/storage";
import type { RaidingClient } from "../lib/kfc-raiding/transport";

const config = raidingConfigSchema.parse({
  version: 1,
  guildId: kfcGuildId,
  applicationId: "1554796912673169428",
  hub: {
    channelId: "1557974287602819164",
    messageId: "1565932328940490762",
  },
  spaces: {
    forever: {
      categoryId: "1548517693957869619",
      schedule: {
        channelId: "1565932272631283853",
        messageId: "1565932279027466271",
      },
      forumId: "1565932273944231957",
      forumGuideId: "1565932275265441916",
      chatId: "1548519535177629707",
      alertRoleId: "1565932271435911270",
      alerts: {
        channelId: "1565932272631283853",
        messageId: "1565932292281475134",
      },
      tags: {},
    },
    tbc: {
      categoryId: "1441654698519040114",
      schedule: {
        channelId: "1460899582824153140",
        messageId: "1565932315002273943",
      },
      forumId: "1565932309171937411",
      forumGuideId: "1565932309171937412",
      chatId: "1557974295651557436",
      alertRoleId: "1565932306462408744",
      alerts: {
        channelId: "1460899582824153140",
        messageId: "1565932315002273944",
      },
      tags: {},
    },
  },
});
const now = new Date("2026-12-03T08:00:00Z");

function session(changes: Partial<RaidSession> = {}): RaidSession {
  return {
    key: "managed:cmvvvp1ti000i5o4so5rn2o81",
    game: "forever",
    title: "Morning Barrow Deeps",
    activity: "Barrow Deeps",
    eventType: "raid",
    startsAt: "2026-12-11T10:00:00Z",
    endsAt: "2026-12-11T12:00:00Z",
    status: "open",
    signupUrl:
      "https://www.wowforeverdiscord.online/raids/cmvvvp1ti000i5o4so5rn2o81",
    sourceGuildId: kfcGuildId,
    sourceChannelId: "1565939837372989495",
    sourceMessageId: "1565939837372989496",
    sourceForumId: config.spaces.forever.forumId,
    host: "DJ",
    capacity: 10,
    confirmed: 0,
    registered: 5,
    source: "managed",
    ...changes,
  };
}

function description(
  source: RaidSession,
  posts: RaidingState["posts"] = {},
): string {
  return schedulePanel(source.game, [source], config, now, now, false, posts)
    .embeds.map((embed) => embed.description ?? "")
    .join("\n");
}

for (const game of ["forever", "tbc"] as const) {
  test(`${game} schedule opens the original Discord signup without a wrapper receipt`, () => {
    const source = session({ game });
    const text = description(source);
    assert(
      text.includes(
        `https://discord.com/channels/${kfcGuildId}/${source.sourceChannelId}/${source.sourceMessageId}`,
      ),
    );
    assert(!text.includes(source.signupUrl));
  });
}

test("other planned groups also stay inside Discord", () => {
  const source = session({ eventType: "questing" });
  const text = description(source);
  assert(
    text.includes(
      `https://discord.com/channels/${kfcGuildId}/${source.sourceChannelId}/${source.sourceMessageId}`,
    ),
  );
  assert(!text.includes(source.signupUrl));
});

test("a delivered session conversation is preferred to its original source", () => {
  const source = session();
  const threadId = "1566000000000000070";
  const text = description(source, {
    [source.key]: { status: "sent", threadId },
  });
  assert(
    text.includes(
      `https://discord.com/channels/${kfcGuildId}/${threadId}/${threadId}`,
    ),
  );
  assert(!text.includes(source.sourceMessageId));
});

for (const status of ["creating", "held"] as const) {
  test(`${status} wrapper does not replace the usable original Discord signup`, () => {
    const source = session();
    const text = description(source, {
      [source.key]: { status, threadId: "1566000000000000070" },
    });
    assert(
      text.includes(`/${source.sourceChannelId}/${source.sourceMessageId}`),
    );
    assert(!text.includes(source.signupUrl));
  });
}

test("an explicit source server is preserved instead of inventing a KFC message link", () => {
  const source = session({ sourceGuildId: "1554316932948172940" });
  assert(
    description(source).includes(
      `https://discord.com/channels/${source.sourceGuildId}/${source.sourceChannelId}/${source.sourceMessageId}`,
    ),
  );
});

test("legacy cached sessions without a source server retain their KFC destination", () => {
  const source = session({ sourceGuildId: undefined });
  assert(
    description(source).includes(
      `https://discord.com/channels/${kfcGuildId}/${source.sourceChannelId}/${source.sourceMessageId}`,
    ),
  );
});

test("the opt-in digest uses the same Discord destination without changing its notification scope", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "kfc-schedule-links-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = new RaidingStore(root);
  await store.initialize();
  const state = raidingStateSchema.parse({
    subscriptions: { forever: { "1566000000000000080": "assigned" } },
  });
  const source = session();
  const descriptions: string[] = [];
  const client: RaidingClient = {
    allowChannel(): void {},
    allowOwnedThread(): void {},
    allowSubscriber(): void {},
    async request(route, method, body): Promise<unknown> {
      assert.equal(
        route,
        `/channels/${config.spaces.forever.schedule.channelId}/messages`,
      );
      assert.equal(method, "POST");
      const payload = z
        .object({
          content: z.string(),
          embeds: z.array(z.object({ description: z.string() })),
          allowed_mentions: z.object({
            parse: z.array(z.never()),
            roles: z.array(z.string()),
          }),
        })
        .parse(body);
      assert.equal(payload.content, `<@&${config.spaces.forever.alertRoleId}>`);
      assert.deepEqual(payload.allowed_mentions, {
        parse: [],
        roles: [config.spaces.forever.alertRoleId],
      });
      descriptions.push(payload.embeds[0].description);
      return {
        id: "1566000000000000081",
        channel_id: config.spaces.forever.schedule.channelId,
        author: { id: kfcApplicationId, bot: true },
      };
    },
  };
  await deliverDigests(
    [source],
    { ...config, digestsEnabled: true },
    state,
    store,
    client,
    new Date("2026-12-10T18:00:00Z"),
  );
  assert.equal(descriptions.length, 1);
  assert(
    descriptions[0].includes(
      `https://discord.com/channels/${kfcGuildId}/${source.sourceChannelId}/${source.sourceMessageId}`,
    ),
  );
  assert(!descriptions[0].includes(source.signupUrl));
});
