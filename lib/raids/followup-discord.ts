import { z } from "zod";
import {
  auditChannelSchema,
  auditRoleSchema,
  discordId,
} from "@/lib/discord-audit";
import type { EventView } from "./contracts";
import {
  raidChannelEligible,
  raidChannelGuildSchema,
  raidChannelMemberSchema,
} from "./discord-channels";
import { discordEventPanel } from "./discord-panel";
import { raidDiscordSettings } from "./discord-settings";
import { RaidDiscordError } from "./discord-delivery";
import type { RaidResultsConfig } from "./results-config";
import { localRaidStart } from "./time";

export interface FollowupPublicationTransport {
  verify(organizerId: string): Promise<void>;
  find(event: EventView): Promise<string | null>;
  create(event: EventView): Promise<string>;
}

export function followupDiscord(
  config: RaidResultsConfig,
  request: typeof fetch = fetch,
): FollowupPublicationTransport {
  const resolved = raidDiscordSettings();
  if (!resolved || resolved.applicationId !== config.applicationId)
    throw new Error("Next-raid Discord publishing is unavailable.");
  const settings = resolved;
  const threadSchema = z.object({
    id: discordId,
    guild_id: z.literal(config.guildId),
    parent_id: z.literal(config.sourceForumId),
    owner_id: z.literal(config.applicationId),
    type: z.literal(11),
    name: z.string(),
  });
  let tags: Array<{ id: string; name: string }> = [];
  let verified = false;
  async function call(
    route: string,
    method = "GET",
    body?: unknown,
  ): Promise<unknown> {
    const response = await request(`https://discord.com/api/v10${route}`, {
      method,
      headers: {
        Authorization: `Bot ${settings.token}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new RaidDiscordError(response.status);
    }
    const text = await response.text();
    if (text.length > 2097152)
      throw new Error("Next-raid Discord response too large.");
    return JSON.parse(text) as unknown;
  }
  return {
    async verify(organizerId): Promise<void> {
      discordId.parse(organizerId);
      z.object({
        id: z.literal(config.applicationId),
        bot: z.literal(true),
      }).parse(await call("/users/@me"));
      const forum = auditChannelSchema.parse(
        await call(`/channels/${config.sourceForumId}`),
      );
      const guild = raidChannelGuildSchema.parse(
        await call(`/guilds/${config.guildId}`),
      );
      const roles = z
        .array(auditRoleSchema)
        .parse(await call(`/guilds/${config.guildId}/roles`));
      const bot = raidChannelMemberSchema.parse(
        await call(`/guilds/${config.guildId}/members/${config.applicationId}`),
      );
      const organizer = raidChannelMemberSchema.parse(
        await call(`/guilds/${config.guildId}/members/${organizerId}`),
      );
      if (
        forum.type !== 15 ||
        forum.id !== config.sourceForumId ||
        forum.guild_id !== config.guildId ||
        guild.id !== config.guildId ||
        bot.user.id !== config.applicationId ||
        organizer.user.id !== organizerId ||
        !raidChannelEligible(
          { ...forum, type: 0 },
          guild,
          roles,
          bot,
          organizer,
        ) ||
        !raidChannelEligible(
          {
            ...forum,
            parent_id: forum.id,
            type: 11,
          },
          guild,
          roles,
          bot,
          organizer,
          forum,
        )
      )
        throw new RaidDiscordError(403);
      tags = forum.available_tags ?? [];
      verified = true;
    },
    async find(event): Promise<string | null> {
      if (!verified) throw new Error("Verify the next-raid forum first.");
      const active = z
        .object({ threads: z.array(z.unknown()) })
        .parse(await call(`/guilds/${config.guildId}/threads/active`));
      const archived = z
        .object({ threads: z.array(z.unknown()) })
        .parse(
          await call(
            `/channels/${config.sourceForumId}/threads/archived/public?limit=100`,
          ),
        );
      const candidates = new Set<string>();
      for (const raw of [...active.threads, ...archived.threads]) {
        const parsed = threadSchema.safeParse(raw);
        if (parsed.success && parsed.data.name === event.title.slice(0, 100))
          candidates.add(parsed.data.id);
      }
      if (candidates.size > 10)
        throw new Error("Next-raid recovery needs operator review.");
      const matches: string[] = [];
      for (const threadId of candidates) {
        const message = z
          .object({
            id: z.literal(threadId),
            channel_id: z.literal(threadId),
            author: z.object({
              id: z.literal(config.applicationId),
              bot: z.literal(true),
            }),
            embeds: z
              .array(z.object({ url: z.string().optional() }))
              .default([]),
          })
          .parse(await call(`/channels/${threadId}/messages/${threadId}`));
        if (
          message.embeds.some(
            (embed) => embed.url === `${settings.origin}/raids/${event.id}`,
          )
        )
          matches.push(threadId);
      }
      if (matches.length > 1)
        throw new Error("Duplicate next-raid posts need operator review.");
      return matches[0] ?? null;
    },
    async create(event): Promise<string> {
      if (!verified) throw new Error("Verify the next-raid forum first.");
      const hour = Number(
        localRaidStart(event.startsAt, event.region).slice(11, 13),
      );
      const appliedTags = tags
        .filter((tag) =>
          [
            "Open",
            "Guild priority",
            hour < 17 ? "Morning/daytime" : "Evening",
            ...(event.title.toLowerCase().includes("semi-hardcore")
              ? ["Semi-hardcore"]
              : []),
          ].includes(tag.name),
        )
        .slice(0, 5)
        .map((tag) => tag.id);
      const thread = threadSchema.parse(
        await call(`/channels/${config.sourceForumId}/threads`, "POST", {
          name: event.title.slice(0, 100),
          auto_archive_duration: 10080,
          applied_tags: appliedTags,
          message: {
            ...discordEventPanel(event, settings.origin),
            flags: 4096,
          },
        }),
      );
      return thread.id;
    },
  };
}
