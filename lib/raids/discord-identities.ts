import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import {
  createDiscordProfileReader,
  type DiscordProfileReader,
} from "@/lib/discord-member-profile";
import type { EventView, SignupView } from "./contracts";

interface IdentitySettings {
  botToken: string;
  guildIds: readonly string[];
}

let currentReader: { token: string; read: DiscordProfileReader } | undefined;

export async function withRosterDiscordIdentities(
  event: EventView,
  settings: IdentitySettings,
  database: Pick<PrismaClient, "foreverRaidEvent"> = db,
): Promise<EventView> {
  if (!event.signups.length) return event;
  // The caller must obtain this event through the authorized raid service first.
  const source = await database.foreverRaidEvent.findUniqueOrThrow({
    where: { id: event.id },
    select: {
      discordPost: { select: { guildId: true } },
      signups: {
        where: { id: { in: event.signups.map((signup) => signup.id) } },
        select: {
          id: true,
          member: { select: { discordId: true, displayName: true } },
        },
      },
    },
  });
  if (!currentReader || currentReader.token !== settings.botToken)
    currentReader = {
      token: settings.botToken,
      read: createDiscordProfileReader({ botToken: settings.botToken }),
    };
  const read = currentReader.read;
  const guilds = [
    ...new Set([
      ...(source.discordPost ? [source.discordPost.guildId] : []),
      ...settings.guildIds,
    ]),
  ];
  const identities = new Map<string, NonNullable<SignupView["discord"]>>();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  let cursor = 0;
  try {
    await Promise.all(
      Array.from(
        { length: Math.min(4, source.signups.length) },
        async (): Promise<void> => {
          while (cursor < source.signups.length) {
            const signup = source.signups[cursor++];
            const profile = await read(
              signup.member.discordId,
              guilds,
              controller.signal,
            );
            const savedName = signup.member.displayName.trim();
            identities.set(signup.id, {
              id: signup.member.discordId,
              displayName:
                profile?.displayName ||
                (savedName && savedName !== "Community member"
                  ? savedName
                  : null),
              username: profile?.username ?? null,
            });
          }
        },
      ),
    );
  } finally {
    clearTimeout(timeout);
  }
  return {
    ...event,
    signups: event.signups.map((signup) => ({
      ...signup,
      discord: identities.get(signup.id),
    })),
  };
}
