import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { db } from "../db";
import { kfcGuildId } from "../../content/kfc-community";
import { hasConfirmedRaidClear } from "../raids/results-contracts";
import {
  raidResultsConfig,
  type RaidResultsConfig,
} from "../raids/results-config";
import { ForumOrderStore } from "./forum-order-store";
import {
  forumOrderRepair,
  chronologicalForumCards,
  type DatedForumCard,
} from "./forum-order";
import {
  forumOrderDiscord,
  ForumOrderHttpError,
  ForumOrderNotSent,
  type ForumOrderDiscord,
  type OrderMessage,
} from "./forum-order-discord";

export interface ForumRaidSource {
  eventId: string;
  threadId: string;
  startsAt: Date;
}
interface Options {
  source?: () => Promise<ForumRaidSource[]>;
  transport?: ForumOrderDiscord;
  store?: ForumOrderStore;
  configuration?: RaidResultsConfig;
  now?: Date;
  force?: boolean;
}
let nextPollAt = 0;
export function forumOrderNote(card: ForumRaidSource): string {
  const time = Math.floor(card.startsAt.getTime() / 1000);
  return `📅 **Raid schedule** · <t:${time}:f>\nUse **Sign up** on the original raid post. This run stays listed until the leader confirms a full clear.`;
}
export async function maintainRaidForumOrder(
  database: Pick<PrismaClient, "foreverRaidEvent"> = db,
  options: Options = {},
): Promise<number> {
  const now = options.now ?? new Date();
  if (!options.force && now.getTime() < nextPollAt) return 0;
  nextPollAt = now.getTime() + 15000;
  const config = options.configuration ?? (await raidResultsConfig());
  if (!config) return 0;
  async function load(): Promise<ForumRaidSource[]> {
    if (options.source) return options.source();
    const events = await database.foreverRaidEvent.findMany({
      where: {
        game: "forever",
        eventType: "raid",
        NOT: {
          result: {
            is: { published: { path: ["outcome"], equals: "full_clear" } },
          },
        },
        discordPost: {
          is: {
            guildId: kfcGuildId,
            visibility: "community",
            approvedAt: { not: null },
            messageId: { not: null },
          },
        },
      },
      select: {
        id: true,
        startsAt: true,
        discordPost: { select: { channelId: true } },
        result: { select: { published: true } },
      },
      take: 501,
    });
    if (events.length > 500)
      throw new Error("Raid forum maintenance exceeds its review limit.");
    return events.flatMap((event) =>
      event.discordPost && !hasConfirmedRaidClear(event.result?.published)
        ? [
            {
              eventId: event.id,
              threadId: event.discordPost.channelId,
              startsAt: event.startsAt,
            },
          ]
        : [],
    );
  }
  const store = options.store ?? new ForumOrderStore();
  await store.guard.initialize();
  const release = await store.guard.lock();
  try {
    const state = await store.read();
    const transport = options.transport ?? forumOrderDiscord();
    const sources = await load();
    if (!sources.length) return 0;
    const active = await transport.active();
    const cards: DatedForumCard[] = [];
    for (const card of sources) {
      let thread = active.find((row) => row.id === card.threadId);
      try {
        thread ??= await transport.thread(card.threadId);
        if (thread.thread_metadata.locked)
          throw new Error("Moderator-locked raid requires review.");
        if (thread.thread_metadata.archived)
          thread = await transport.reopen(thread.id);
        cards.push({ ...card, lastMessageId: thread.last_message_id });
      } catch (error: unknown) {
        await store.guard.journal({
          operation: "forum-order-thread-held",
          threadId: card.threadId,
          reason: error instanceof Error ? error.message : "Thread unavailable",
        });
      }
    }
    for (const card of cards) {
      const note = state.notes[card.threadId];
      if (!note) continue;
      if (note.phase === "creating") {
        const matches = (await transport.recent(card.threadId)).filter(
          (message) =>
            message.channel_id === card.threadId &&
            message.content === note.content &&
            message.id !== note.previous?.id &&
            (message.nonce !== undefined
              ? String(message.nonce) === note.nonce
              : /\n\*Schedule refreshed <t:\d+:f>\.\*$/.test(note.content)),
        );
        if (matches.length !== 1) {
          note.phase = "held";
          await store.save(state);
          throw new Error(
            "Raid ordering receipt needs review; no duplicate note will be sent.",
          );
        }
        note.id = matches[0].id;
        note.phase = "sent";
        await store.save(state);
        if (BigInt(matches[0].id) > BigInt(card.lastMessageId ?? card.threadId))
          card.lastMessageId = matches[0].id;
      }
      if (note.phase === "held")
        throw new Error("Raid ordering receipt is held for review.");
      if (note.previous) {
        await transport.remove(card.threadId, note.previous);
        delete note.previous;
        await store.save(state);
      }
    }
    await transport.sortByActivity();
    const expected = chronologicalForumCards(cards);
    let prefix = forumOrderRepair(cards).length;
    for (const [index, card] of expected.entries()) {
      const note = state.notes[card.threadId];
      if (note && note.startsAt !== card.startsAt.toISOString())
        prefix = Math.max(prefix, index + 1);
    }
    if (!prefix || now.getTime() - state.lastRepairAt < 30000) return 0;
    let posted = 0;
    state.lastRepairAt = now.getTime();
    await store.save(state);
    for (const card of expected.slice(0, prefix).reverse()) {
      const fresh = (await load()).find(
        (row) => row.threadId === card.threadId,
      );
      if (!fresh || fresh.startsAt.getTime() !== card.startsAt.getTime()) break;
      const old = state.notes[card.threadId];
      const note = {
        phase: "creating" as const,
        nonce: randomUUID().replaceAll("-", "").slice(0, 24),
        content: `${forumOrderNote(card)}\n*Schedule refreshed <t:${Math.floor(now.getTime() / 1000)}:f>.*`,
        startsAt: card.startsAt.toISOString(),
        ...(old?.id
          ? { previous: { id: old.id, nonce: old.nonce, content: old.content } }
          : {}),
      };
      state.notes[card.threadId] = note;
      await store.save(state);
      let sent: OrderMessage;
      try {
        sent = await transport.post(card.threadId, note.nonce, note.content);
      } catch (error: unknown) {
        if (
          error instanceof ForumOrderNotSent ||
          (error instanceof ForumOrderHttpError && error.status < 500)
        ) {
          if (old) state.notes[card.threadId] = old;
          else delete state.notes[card.threadId];
          await store.save(state);
        }
        throw error;
      }
      state.notes[card.threadId] = { ...note, phase: "sent", id: sent.id };
      await store.save(state);
      posted++;
      if (note.previous) {
        await transport.remove(card.threadId, note.previous);
        delete state.notes[card.threadId].previous;
        await store.save(state);
      }
    }
    if (posted)
      await store.guard.journal({
        operation: "forum-order-repaired",
        posted,
        expected: expected.map((card) => card.threadId),
      });
    return posted;
  } finally {
    await release();
  }
}
