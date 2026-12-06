import { z } from "zod";
import type { RaidResultsConfig } from "./results-config";
import { resultLabels, type ResultSnapshot } from "./results-contracts";
import {
  resultCard,
  resultMarker,
  clearSummaryMessage,
  type ClearSummary,
} from "./results-presentation";
import type { DiscordEventPanel } from "./discord-panel";

export class ResultDiscordError extends Error {
  constructor(readonly status: number) {
    super(`Result Discord HTTP ${status}`);
  }
}
export interface ResultTransport {
  verify(): Promise<void>;
  find(eventId: string): Promise<string | null>;
  publish(
    eventId: string,
    revision: number,
    result: ResultSnapshot,
    threadId: string | null,
  ): Promise<string>;
  archive(
    eventId: string,
    channelId: string,
    messageId: string,
    panel: DiscordEventPanel,
    completed?: boolean,
  ): Promise<void>;
  summary(counts: ClearSummary): Promise<void>;
}
export function resultsDiscord(
  config: RaidResultsConfig,
  request: typeof fetch = fetch,
): ResultTransport {
  const token = process.env.KFCBOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error("Raid history bot credentials unavailable.");
  let tags: Array<{ id: string; name: string }> = [];
  const id = z.string().regex(/^\d{17,20}$/);
  const threadSchema = z.object({
    id,
    guild_id: z.literal(config.guildId),
    parent_id: id,
    owner_id: z.literal(config.applicationId),
    thread_metadata: z.object({ archived: z.boolean(), locked: z.boolean() }),
  });
  async function call(
    route: string,
    method = "GET",
    body?: unknown,
  ): Promise<unknown> {
    const response = await request(`https://discord.com/api/v10${route}`, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: `Bot ${token}`,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new ResultDiscordError(response.status);
    return response.json();
  }
  async function ownedThread(threadId: string, parent: string) {
    const thread = threadSchema.parse(
      await call(`/channels/${id.parse(threadId)}`),
    );
    if (thread.parent_id !== parent)
      throw new Error("Raid history thread destination changed.");
    return thread;
  }
  async function ownedMessage(threadId: string) {
    const message = z
      .object({
        id: z.literal(threadId),
        channel_id: z.literal(threadId),
        author: z.object({ id: z.literal(config.applicationId) }),
        embeds: z
          .array(
            z.object({ footer: z.object({ text: z.string() }).optional() }),
          )
          .default([]),
      })
      .parse(await call(`/channels/${threadId}/messages/${threadId}`));
    return message;
  }
  return {
    async verify(): Promise<void> {
      z.object({
        id: z.literal(config.applicationId),
        bot: z.literal(true),
      }).parse(await call("/users/@me"));
      const forum = z
        .object({
          id: z.literal(config.forumId),
          guild_id: z.literal(config.guildId),
          type: z.literal(15),
          available_tags: z
            .array(z.object({ id: z.string(), name: z.string() }))
            .default([]),
        })
        .parse(await call(`/channels/${config.forumId}`));
      tags = forum.available_tags;
      await ownedThread(config.summaryThreadId, config.forumId);
    },
    async find(eventId): Promise<string | null> {
      const active = z
        .object({
          threads: z.array(
            z.object({ id, parent_id: id.nullable().optional() }),
          ),
        })
        .parse(await call(`/guilds/${config.guildId}/threads/active`));
      const archived = z
        .object({ threads: z.array(z.object({ id, parent_id: id })) })
        .parse(
          await call(
            `/channels/${config.forumId}/threads/archived/public?limit=100`,
          ),
        );
      const candidates = [
        ...new Set(
          [...active.threads, ...archived.threads]
            .filter(
              (row) =>
                row.parent_id === config.forumId &&
                row.id !== config.summaryThreadId,
            )
            .map((row) => row.id),
        ),
      ];
      const matches: string[] = [];
      for (const candidate of candidates) {
        const thread = threadSchema.safeParse(
          await call(`/channels/${candidate}`),
        );
        if (!thread.success || thread.data.parent_id !== config.forumId)
          continue;
        if (
          (await ownedMessage(candidate)).embeds.some(
            (embed) => embed.footer?.text === resultMarker(eventId),
          )
        )
          matches.push(candidate);
      }
      if (matches.length > 1)
        throw new Error("Multiple result posts need operator review.");
      return matches[0] ?? null;
    },
    async publish(eventId, revision, result, threadId): Promise<string> {
      const message = resultCard(eventId, revision, result);
      const name =
        `${result.event.startsAt.slice(0, 10)} · ${result.event.raidName} · ${result.event.leader}`.slice(
          0,
          100,
        );
      const applied_tags = tags
        .filter((tag) =>
          [resultLabels[result.outcome], result.event.raidName].includes(
            tag.name,
          ),
        )
        .map((tag) => tag.id)
        .slice(0, 5);
      if (!threadId) {
        const thread = threadSchema.parse(
          await call(`/channels/${config.forumId}/threads`, "POST", {
            name,
            applied_tags,
            auto_archive_duration: 10080,
            message: { ...message, flags: 4096 },
          }),
        );
        if (thread.parent_id !== config.forumId)
          throw new Error("Created result destination mismatch.");
        return thread.id;
      }
      const thread = await ownedThread(threadId, config.forumId);
      if (
        !(await ownedMessage(threadId)).embeds.some(
          (embed) => embed.footer?.text === resultMarker(eventId),
        )
      )
        throw new Error("Result post ownership marker changed.");
      if (thread.thread_metadata.locked)
        throw new Error("Result post was locked by a moderator.");
      if (thread.thread_metadata.archived)
        await call(`/channels/${threadId}`, "PATCH", { archived: false });
      await call(`/channels/${threadId}`, "PATCH", { name, applied_tags });
      await call(
        `/channels/${threadId}/messages/${threadId}`,
        "PATCH",
        message,
      );
      if (thread.thread_metadata.archived)
        await call(`/channels/${threadId}`, "PATCH", { archived: true });
      return threadId;
    },
    async archive(
      eventId,
      channelId,
      messageId,
      panel,
      completed = true,
    ): Promise<void> {
      const thread = await ownedThread(channelId, config.sourceForumId);
      id.parse(messageId);
      const message = z
        .object({
          author: z.object({ id: z.literal(config.applicationId) }),
          embeds: z.array(z.object({ url: z.string().optional() })),
        })
        .parse(await call(`/channels/${channelId}/messages/${messageId}`));
      if (
        !message.embeds.some(
          (embed) =>
            embed.url && new URL(embed.url).pathname === `/raids/${eventId}`,
        )
      )
        throw new Error("Original raid post identity changed.");
      if (
        !completed &&
        (thread.thread_metadata.archived || thread.thread_metadata.locked)
      )
        await call(`/channels/${channelId}`, "PATCH", {
          archived: false,
          locked: false,
        });
      if (
        !completed ||
        (!thread.thread_metadata.archived && !thread.thread_metadata.locked)
      )
        await call(
          `/channels/${channelId}/messages/${messageId}`,
          "PATCH",
          panel,
        );
      if (
        completed &&
        (!thread.thread_metadata.archived || !thread.thread_metadata.locked)
      )
        await call(`/channels/${channelId}`, "PATCH", {
          archived: true,
          locked: true,
        });
    },
    async summary(counts): Promise<void> {
      const thread = await ownedThread(config.summaryThreadId, config.forumId);
      const message = await ownedMessage(thread.id);
      if (
        !message.embeds.some(
          (embed) =>
            embed.footer?.text ===
            "KFC raid history · Maintained automatically",
        )
      )
        throw new Error("History summary was changed by a moderator.");
      if (thread.thread_metadata.archived || thread.thread_metadata.locked)
        throw new Error("History summary moderator state changed.");
      await call(
        `/channels/${thread.id}/messages/${thread.id}`,
        "PATCH",
        clearSummaryMessage(counts),
      );
    },
  };
}
