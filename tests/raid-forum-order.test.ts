import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  chronologicalForumCards,
  forumOrderRepair,
  type DatedForumCard,
} from "../lib/kfc-raiding/forum-order";
import { ForumOrderStore } from "../lib/kfc-raiding/forum-order-store";
import {
  maintainRaidForumOrder,
  type ForumRaidSource,
} from "../lib/kfc-raiding/forum-order-worker";
import {
  ForumOrderHttpError,
  forumOrderDiscord,
  type ForumOrderDiscord,
  type OrderMessage,
  type OrderThread,
} from "../lib/kfc-raiding/forum-order-discord";
import { upcomingSessions } from "../lib/kfc-raiding/presentation";
import type { RaidSession } from "../lib/kfc-raiding/contracts";

const id = (n: number): string => String(1579000000000000000n + BigInt(n));
const now = new Date("2026-12-06T19:00:00Z");
const config = {
  guildId: "1411533815356194968" as const,
  applicationId: "1554796912673169428" as const,
  sourceForumId: "1565932273944231957" as const,
  forumId: id(90),
  summaryThreadId: id(91),
};
test("Discord ordering writes are silent and reject foreign threads, pinned guides and modified notes", async () => {
  const previous = process.env.KFCBOT_TOKEN;
  process.env.KFCBOT_TOKEN = "synthetic-ordering-test";
  try {
    let foreign = true,
      modified = true,
      pinned = false,
      writes = 0;
    const transport = forumOrderDiscord(
      async (raw, init): Promise<Response> => {
        if (init?.method !== "GET") writes++;
        const thread = {
          id: id(1),
          guild_id: foreign ? id(99) : config.guildId,
          parent_id: config.sourceForumId,
          owner_id: config.applicationId,
          type: 11,
          flags: pinned ? 2 : 0,
          last_message_id: id(9),
          thread_metadata: { archived: false, locked: false },
        };
        if (String(raw).includes("/messages/") && init?.method === "GET")
          return Response.json({
            id: id(9),
            channel_id: id(1),
            author: { id: config.applicationId, bot: true },
            content: modified ? "Changed by a moderator" : "Original note",
          });
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          assert.deepEqual(body.allowed_mentions, { parse: [] });
          assert.equal(body.flags, 4096);
          assert.equal(body.enforce_nonce, true);
          return Response.json({
            id: id(10),
            channel_id: id(1),
            author: { id: config.applicationId, bot: true },
            content: body.content,
            nonce: body.nonce,
          });
        }
        return Response.json(thread);
      },
    );
    await assert.rejects(transport.post(id(1), "note", "Schedule"));
    assert.equal(writes, 0);
    foreign = false;
    pinned = true;
    await assert.rejects(transport.post(id(1), "note", "Schedule"));
    assert.equal(writes, 0);
    pinned = false;
    await assert.rejects(
      transport.remove(id(1), {
        id: id(9),
        nonce: "old",
        content: "Original note",
      }),
      /changed/,
    );
    assert.equal(writes, 0);
    await transport.post(id(1), "note", "Schedule");
    assert.equal(writes, 1);
    modified = false;
    await transport.remove(id(1), {
      id: id(9),
      nonce: "old",
      content: "Original note",
    });
    assert.equal(
      writes,
      2,
      "Discord can omit a nonce when returning an owned message",
    );
  } finally {
    if (previous === undefined) delete process.env.KFCBOT_TOKEN;
    else process.env.KFCBOT_TOKEN = previous;
  }
});
function permutations<T>(values: T[]): T[][] {
  if (!values.length) return [[]];
  return values.flatMap((value, index) =>
    permutations(values.filter((_, n) => n !== index)).map((tail) => [
      value,
      ...tail,
    ]),
  );
}
test("date-order repair produces the required order for every six-card permutation, including equal starts", () => {
  const cards: DatedForumCard[] = Array.from({ length: 6 }, (_, i) => ({
    eventId: String(i),
    threadId: id(i + 1),
    startsAt: new Date(now.getTime() + Math.floor(i / 2) * 86400000),
    lastMessageId: null,
  }));
  const expected = chronologicalForumCards(cards).map((card) => card.threadId);
  for (const permutation of permutations(cards)) {
    const snapshot = permutation.map((card, index) => ({
      ...card,
      lastMessageId: id(100 - index),
    }));
    const repair = forumOrderRepair(snapshot);
    const result = snapshot.map((card) => card.threadId);
    for (const card of repair) {
      result.splice(result.indexOf(card.threadId), 1);
      result.unshift(card.threadId);
    }
    assert.deepEqual(result, expected);
    assert.equal(
      forumOrderRepair(
        expected.map((threadId, index) => ({
          ...cards.find((card) => card.threadId === threadId)!,
          lastMessageId: id(200 - index),
        })),
      ).length,
      0,
    );
  }
});

async function fixture(context: TestContext) {
  const root = await mkdtemp(path.join(tmpdir(), "raid-forum-order-"));
  context.after(() => rm(root, { recursive: true, force: true }));
  const store = new ForumOrderStore(root);
  const sources: ForumRaidSource[] = [1, 2, 3].map((n) => ({
    eventId: String(n),
    threadId: id(n),
    startsAt: new Date(now.getTime() + n * 86400000),
  }));
  const threads: OrderThread[] = sources.map((card, n) => ({
    id: card.threadId,
    guild_id: config.guildId,
    parent_id: config.sourceForumId,
    owner_id: config.applicationId,
    type: 11,
    flags: 0,
    last_message_id: id(101 + n),
    thread_metadata: { archived: false, locked: false },
  }));
  const messages: OrderMessage[] = [];
  let sequence = 200,
    posts = 0,
    deletions = 0,
    reopens = 0,
    lost = false,
    reject = false;
  const transport: ForumOrderDiscord = {
    active: async () =>
      threads
        .filter((thread) => !thread.thread_metadata.archived)
        .map((thread) => structuredClone(thread)),
    thread: async (threadId) =>
      structuredClone(threads.find((thread) => thread.id === threadId)!),
    sortByActivity: async () => {},
    reopen: async (threadId) => {
      const thread = threads.find((thread) => thread.id === threadId)!;
      thread.thread_metadata.archived = false;
      reopens++;
      return structuredClone(thread);
    },
    recent: async (threadId) =>
      messages.filter((message) => message.channel_id === threadId),
    remove: async (_threadId, message) => {
      const index = messages.findIndex((row) => row.id === message.id);
      if (index >= 0) messages.splice(index, 1);
      deletions++;
    },
    post: async (threadId, nonce, content) => {
      if (reject) {
        reject = false;
        throw new ForumOrderHttpError(429);
      }
      const message = {
        id: id(sequence++),
        channel_id: threadId,
        nonce,
        content,
        author: { id: config.applicationId, bot: true as const },
      };
      messages.push(message);
      threads.find((thread) => thread.id === threadId)!.last_message_id =
        message.id;
      posts++;
      if (lost) {
        lost = false;
        throw new Error("Synthetic lost create response");
      }
      return message;
    },
  };
  const options = {
    store,
    source: async () => sources,
    transport,
    configuration: config,
    now,
    force: true,
  };
  return {
    store,
    sources,
    threads,
    messages,
    options,
    stats: () => ({ posts, deletions, reopens }),
    lose: () => {
      lost = true;
    },
    reject: () => {
      reject = true;
    },
  };
}
test("repairs actual cards, remains quiet when sorted, and rotates only its own previous notes", async (context) => {
  const f = await fixture(context);
  assert.equal(await maintainRaidForumOrder(undefined, f.options), 2);
  assert.equal(
    await maintainRaidForumOrder(undefined, {
      ...f.options,
      now: new Date(now.getTime() + 60000),
    }),
    0,
  );
  f.threads[2].last_message_id = id(999);
  assert.equal(
    await maintainRaidForumOrder(undefined, {
      ...f.options,
      now: new Date(now.getTime() + 120000),
    }),
    2,
  );
  assert.deepEqual(f.stats(), { posts: 4, deletions: 2, reopens: 0 });
  assert.equal(f.messages.length, 2);
});
test("recovers a lost create response even when Discord omits the nonce on subsequent reads", async (context) => {
  const f = await fixture(context);
  f.lose();
  await assert.rejects(
    maintainRaidForumOrder(undefined, f.options),
    /lost create/,
  );
  assert.equal(f.stats().posts, 1);
  delete f.messages[0].nonce;
  await maintainRaidForumOrder(undefined, {
    ...f.options,
    now: new Date(now.getTime() + 60000),
  });
  assert.equal(f.stats().posts, 2);
  assert(
    Object.values((await f.store.read()).notes).every(
      (note) => note.phase === "sent",
    ),
  );
});
test("an unresolved creation receipt holds without repeatedly posting", async (context) => {
  const f = await fixture(context);
  f.lose();
  await assert.rejects(maintainRaidForumOrder(undefined, f.options));
  f.messages.length = 0;
  await assert.rejects(
    maintainRaidForumOrder(undefined, {
      ...f.options,
      now: new Date(now.getTime() + 60000),
    }),
    /receipt needs review/,
  );
  await assert.rejects(
    maintainRaidForumOrder(undefined, {
      ...f.options,
      now: new Date(now.getTime() + 120000),
    }),
    /held for review/,
  );
  assert.equal(f.stats().posts, 1);
});
test("a definite rate limit remains retryable instead of becoming an uncertain creation", async (context) => {
  const f = await fixture(context);
  f.reject();
  await assert.rejects(maintainRaidForumOrder(undefined, f.options), /429/);
  assert.equal(Object.keys((await f.store.read()).notes).length, 0);
  assert.equal(
    await maintainRaidForumOrder(undefined, {
      ...f.options,
      now: new Date(now.getTime() + 60000),
    }),
    2,
  );
});
test("uncleared raids survive the scheduled end and automatic inactivity archiving; moderator locks are respected", async (context) => {
  const f = await fixture(context);
  for (const source of f.sources)
    source.startsAt = new Date("2026-10-01T10:00:00Z");
  f.threads[0].thread_metadata.archived = true;
  f.threads[2].thread_metadata.locked = true;
  await maintainRaidForumOrder(undefined, f.options);
  assert.equal(f.stats().reopens, 1);
  assert(f.threads[2].thread_metadata.locked);
  assert(!f.messages.some((message) => message.channel_id === f.threads[2].id));
  const session: RaidSession = {
    key: "managed:old",
    game: "forever",
    eventType: "raid",
    title: "Awaiting clear",
    activity: "Hyjal",
    startsAt: "2026-10-01T10:00:00Z",
    endsAt: "2026-10-01T12:00:00Z",
    status: "open",
    signupUrl: "https://example.test/raid",
    sourceChannelId: id(1),
    sourceMessageId: id(1),
    host: "DJ",
    capacity: 20,
    confirmed: 0,
    registered: 0,
    source: "managed",
  };
  assert.equal(upcomingSessions([session], "forever", now, 60, true).length, 1);
  assert.equal(
    upcomingSessions([{ ...session, status: "finished" }], "forever", now, 60)
      .length,
    0,
  );
});
