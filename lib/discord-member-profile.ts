import { z } from "zod";

const snowflake = /^\d{17,20}$/;
const userSchema = z.object({
  id: z.string().regex(snowflake),
  username: z.string().min(1).max(100),
  global_name: z.string().max(100).nullish(),
  bot: z.boolean().optional(),
});
const memberSchema = z.object({
  nick: z.string().max(100).nullish(),
  user: userSchema,
});

export interface DiscordMemberProfile {
  displayName: string;
  username: string;
}

export type DiscordProfileReader = (
  discordId: string,
  guildIds: readonly string[],
  signal: AbortSignal,
) => Promise<DiscordMemberProfile | null>;

interface ReaderOptions {
  botToken: string;
  request?: typeof fetch;
  now?: () => number;
}

export function createDiscordProfileReader({
  botToken,
  request = fetch,
  now = Date.now,
}: ReaderOptions): DiscordProfileReader {
  const cache = new Map<
    string,
    {
      profile: DiscordMemberProfile | null;
      expiresAt: number;
    }
  >();
  let blockedUntil = 0;

  return async (
    discordId,
    guildIds,
    signal,
  ): Promise<DiscordMemberProfile | null> => {
    const guilds = [...new Set(guildIds)]
      .filter((id) => snowflake.test(id))
      .slice(0, 5);
    if (!snowflake.test(discordId) || !botToken) return null;
    const key = `${guilds.join(",")}:${discordId}`;
    const previous = cache.get(key);
    if (previous && previous.expiresAt > now()) return previous.profile;
    if (signal.aborted || blockedUntil > now())
      return previous?.profile ?? null;
    let profile: DiscordMemberProfile | null = null;
    try {
      const routes = [
        ...guilds.map((guildId) => `/guilds/${guildId}/members/${discordId}`),
        `/users/${discordId}`,
      ];
      for (const route of routes) {
        const response = await request(`https://discord.com/api/v10${route}`, {
          method: "GET",
          headers: { Authorization: `Bot ${botToken}` },
          cache: "no-store",
          redirect: "error",
          signal,
        });
        if (response.status === 429) {
          const delay = Number(response.headers.get("retry-after"));
          blockedUntil =
            now() + (Number.isFinite(delay) && delay > 0 ? delay : 30) * 1000;
          break;
        }
        if (!response.ok) continue;
        const body: unknown = await response.json();
        const member = memberSchema.safeParse(body);
        const user = userSchema.safeParse(
          member.success ? member.data.user : body,
        );
        if (!user.success || user.data.id !== discordId || user.data.bot)
          continue;
        profile = {
          displayName:
            (member.success ? member.data.nick?.trim() : null) ||
            user.data.global_name?.trim() ||
            user.data.username,
          username: user.data.username,
        };
        break;
      }
    } catch {
      // Cosmetic identity lookups must not break raid access or imply departure.
    }
    const result = profile ?? previous?.profile ?? null;
    cache.delete(key);
    cache.set(key, {
      profile: result,
      expiresAt: now() + (profile ? 600000 : 60000),
    });
    if (cache.size > 512) cache.delete(cache.keys().next().value!);
    return result;
  };
}
