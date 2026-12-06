import { z } from "zod";
import { kfcApplicationId, kfcGuildId } from "../../content/kfc-community";
import { forumGuide, raidForumGuideTitle } from "../../content/kfc-raiding";
import {
  discordMessageSchema,
  editionLabels,
  type Edition,
  type MessagePayload,
  type RaidSession,
  type RaidingConfig,
  type RaidingState,
} from "./contracts";
import { editableMessage, updateOwnedMessage } from "./delivery";
import { managedThreadSchema } from "./managed-threads";
import { checksum, messageLink, schedulePanel } from "./presentation";
import type { RaidingStore } from "./storage";
import type { RaidingClient } from "./transport";

const guideThreadSchema = managedThreadSchema.extend({
  flags: z.number().int().nonnegative(),
});

export function forumSchedulePanel(
  game: Edition,
  sessions: readonly RaidSession[],
  config: RaidingConfig,
  now: Date,
  verifiedAt: Date,
  stale = false,
  posts: RaidingState["posts"] = {},
): MessagePayload {
  const schedule = schedulePanel(
    game,
    sessions,
    config,
    now,
    verifiedAt,
    stale,
    posts,
  );
  const guide = forumGuide(game);
  const space = config.spaces[game];
  const buttons = schedule.components
    .flatMap((row) => row.components)
    .filter(
      (button): boolean =>
        button.url !== messageLink(space.forumId) &&
        button.url !== messageLink(space.forumGuideId),
    );
  return {
    ...schedule,
    embeds: [
      {
        ...schedule.embeds[0],
        title: `${editionLabels[game]} · Upcoming raids · Closest first`,
      },
      ...guide.embeds,
    ],
    components: [
      {
        type: 1,
        components: [
          ...buttons,
          ...guide.components.flatMap((row) => row.components),
        ],
      },
    ],
  };
}

export async function syncForumSchedule(
  game: Edition,
  sessions: readonly RaidSession[],
  config: RaidingConfig,
  state: RaidingState,
  store: RaidingStore,
  client: RaidingClient,
  now: Date,
  verifiedAt: Date,
  stale = false,
): Promise<void> {
  const space = config.spaces[game];
  client.allowChannel(space.forumGuideId);
  const route = `/channels/${space.forumGuideId}`;
  const before = guideThreadSchema.parse(await client.request(route));
  if (
    before.id !== space.forumGuideId ||
    before.parent_id !== space.forumId ||
    before.thread_metadata.locked ||
    !(before.flags & 2)
  )
    throw new Error("Pinned raid guide identity or moderator state changed.");
  const payload = forumSchedulePanel(
    game,
    sessions,
    config,
    now,
    verifiedAt,
    stale,
    state.posts,
  );
  const key = `forum-schedule:${game}`;
  if (!state.panels[key]) {
    const message = discordMessageSchema.parse(
      await client.request(`${route}/messages/${space.forumGuideId}`),
    );
    if (
      message.author.id !== kfcApplicationId ||
      !message.author.bot ||
      message.channel_id !== before.id ||
      message.id !== before.id
    )
      throw new Error("Pinned raid guide message ownership changed.");
    const actual = checksum(editableMessage(message));
    if (
      actual !== checksum(editableMessage(forumGuide(game))) &&
      actual !== checksum(editableMessage(payload))
    )
      throw new Error(
        "Pinned raid guide was customized; review before adopting it.",
      );
    state.panels[key] = actual;
  }
  const titleKey = `forum-schedule-title:${game}`;
  const titleHash = checksum(before.name);
  if (
    before.name !== raidForumGuideTitle &&
    (state.panels[titleKey]
      ? state.panels[titleKey] !== titleHash
      : before.name !== "Read first · How to join a raid")
  )
    throw new Error("Pinned raid guide title changed outside synchronization.");
  client.allowOwnedThread(before.id);
  if (before.name !== raidForumGuideTitle || before.thread_metadata.archived) {
    await store.journal({
      operation: "forum-schedule-title",
      game,
      threadId: before.id,
      before: before.name,
      desired: raidForumGuideTitle,
    });
    const after = guideThreadSchema.parse(
      await client.request(
        route,
        "PATCH",
        {
          name: raidForumGuideTitle,
          ...(before.thread_metadata.archived ? { archived: false } : {}),
        },
        async (): Promise<void> => {
          const current = guideThreadSchema.parse(await client.request(route));
          if (JSON.stringify(current) !== JSON.stringify(before))
            throw new Error("Pinned raid guide changed before editing.");
        },
      ),
    );
    if (
      after.id !== before.id ||
      after.guild_id !== kfcGuildId ||
      after.parent_id !== space.forumId ||
      after.name !== raidForumGuideTitle ||
      !(after.flags & 2) ||
      after.thread_metadata.archived
    )
      throw new Error("Pinned raid guide title readback mismatch.");
  }
  state.panels[titleKey] = checksum(raidForumGuideTitle);
  await updateOwnedMessage(
    key,
    before.id,
    before.id,
    payload,
    state,
    store,
    client,
  );
  await store.save(state);
}
