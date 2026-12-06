import { z } from "zod";
import { kfcApplicationId, kfcGuildId } from "../../content/kfc-community";
import { raidingLayout } from "../../content/kfc-raiding";
import { discordId } from "../discord-audit";

const forumId = "1565932273944231957";
export const orderThreadSchema = z.object({
  id: discordId,
  guild_id: z.literal(kfcGuildId),
  parent_id: z.literal(forumId),
  owner_id: z.literal(kfcApplicationId),
  type: z.literal(11),
  flags: z.number().default(0),
  last_message_id: discordId.nullable().default(null),
  thread_metadata: z.object({ archived: z.boolean(), locked: z.boolean() }),
});
export type OrderThread = z.infer<typeof orderThreadSchema>;
export const orderMessageSchema = z.object({
  id: discordId,
  channel_id: discordId,
  author: z.object({ id: z.literal(kfcApplicationId), bot: z.literal(true) }),
  content: z.string(),
  nonce: z.union([z.string(), z.number()]).optional(),
});
export type OrderMessage = z.infer<typeof orderMessageSchema>;
export class ForumOrderHttpError extends Error {
  constructor(readonly status: number) {
    super(`Raid ordering HTTP ${status}`);
  }
}
export class ForumOrderNotSent extends Error {}
export interface ForumOrderDiscord {
  active(): Promise<OrderThread[]>;
  thread(id: string): Promise<OrderThread>;
  sortByActivity(): Promise<void>;
  reopen(id: string): Promise<OrderThread>;
  post(id: string, nonce: string, content: string): Promise<OrderMessage>;
  recent(id: string): Promise<OrderMessage[]>;
  remove(
    id: string,
    message: { id: string; nonce: string; content: string },
  ): Promise<void>;
}

export function forumOrderDiscord(
  request: typeof fetch = fetch,
): ForumOrderDiscord {
  const token = process.env.KFCBOT_TOKEN || process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error("Raid ordering credentials unavailable.");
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
    if (response.status === 404 && method === "DELETE") return null;
    if (!response.ok) throw new ForumOrderHttpError(response.status);
    return response.status === 204 ? null : response.json();
  }
  async function owned(id: string): Promise<OrderThread> {
    const thread = orderThreadSchema.parse(
      await call(`/channels/${discordId.parse(id)}`),
    );
    if (thread.id !== id || thread.flags & 2)
      throw new Error("Raid ordering destination changed or is pinned.");
    return thread;
  }
  return {
    async active(): Promise<OrderThread[]> {
      z.object({ id: z.literal(kfcApplicationId), bot: z.literal(true) }).parse(
        await call("/users/@me"),
      );
      const active = z
        .object({ threads: z.array(z.unknown()) })
        .parse(await call(`/guilds/${kfcGuildId}/threads/active`));
      return active.threads.flatMap((raw) => {
        const parsed = orderThreadSchema.safeParse(raw);
        return parsed.success && !(parsed.data.flags & 2) ? [parsed.data] : [];
      });
    },
    thread: owned,
    async sortByActivity(): Promise<void> {
      const schema = z.object({
        id: z.literal(forumId),
        type: z.literal(15),
        guild_id: z.literal(kfcGuildId),
        parent_id: z.literal(raidingLayout.forever.categoryId),
        default_sort_order: z.number().nullable(),
      });
      const forum = schema.parse(await call(`/channels/${forumId}`));
      if (forum.default_sort_order !== 0) {
        schema
          .extend({ default_sort_order: z.literal(0) })
          .parse(
            await call(`/channels/${forumId}`, "PATCH", {
              default_sort_order: 0,
            }),
          );
      }
    },
    async reopen(id): Promise<OrderThread> {
      const thread = await owned(id);
      if (thread.thread_metadata.locked)
        throw new Error(
          "Raid was locked by a moderator; review before reopening.",
        );
      return orderThreadSchema.parse(
        await call(`/channels/${id}`, "PATCH", { archived: false }),
      );
    },
    async post(id, nonce, content): Promise<OrderMessage> {
      try {
        const thread = await owned(id);
        if (thread.thread_metadata.locked || thread.thread_metadata.archived)
          throw new Error("Raid is not open for schedule maintenance.");
      } catch {
        throw new ForumOrderNotSent(
          "Raid changed before schedule maintenance; no note sent.",
        );
      }
      const message = orderMessageSchema.parse(
        await call(`/channels/${id}/messages`, "POST", {
          content,
          nonce,
          enforce_nonce: true,
          allowed_mentions: { parse: [] },
          flags: 4096,
        }),
      );
      if (message.channel_id !== id || message.content !== content)
        throw new Error("Raid ordering message mismatch.");
      return message;
    },
    async recent(id): Promise<OrderMessage[]> {
      await owned(id);
      const raw = z
        .array(z.unknown())
        .parse(await call(`/channels/${id}/messages?limit=100`));
      return raw.flatMap((row) => {
        const parsed = orderMessageSchema.safeParse(row);
        return parsed.success ? [parsed.data] : [];
      });
    },
    async remove(id, message): Promise<void> {
      await owned(id);
      if (message.id === id) throw new Error("Cannot remove a raid starter.");
      let actual: OrderMessage;
      try {
        actual = orderMessageSchema.parse(
          await call(`/channels/${id}/messages/${discordId.parse(message.id)}`),
        );
      } catch (error: unknown) {
        if (error instanceof ForumOrderHttpError && error.status === 404)
          return;
        throw error;
      }
      if (
        actual.channel_id !== id ||
        actual.content !== message.content ||
        String(actual.nonce ?? "") !== message.nonce
      )
        throw new Error(
          "The previous ordering note changed; it will not be removed.",
        );
      await call(
        `/channels/${id}/messages/${discordId.parse(message.id)}`,
        "DELETE",
      );
    },
  };
}
