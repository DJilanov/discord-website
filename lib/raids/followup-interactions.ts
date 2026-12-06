import { z } from "zod";
import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { HttpError, rateLimit } from "@/lib/security";
import { encryptToken } from "@/lib/discord-bridge/crypto";
import { nativeTokenKey } from "./native-interactions";
import { raidDiscordSettings } from "./discord-settings";
import { jsonChecksum } from "./json";
import {
  nativeAcknowledgementSchema,
  type NativeAcknowledgement,
} from "./native-contracts";

const snowflake = z.string().regex(/^\d{17,20}$/);
export const followupInteractionSchema = z.object({
  id: snowflake,
  type: z.literal(3),
  application_id: snowflake,
  guild_id: z.never().optional(),
  member: z.never().optional(),
  channel_id: snowflake,
  user: z.object({ id: snowflake, bot: z.boolean().optional() }),
  message: z.object({
    id: snowflake,
    author: z.object({ id: snowflake, bot: z.literal(true) }),
  }),
  data: z.object({
    custom_id: z.string().regex(/^rnext:[a-f0-9-]{36}:(join|decline)$/),
    component_type: z.literal(2).optional(),
  }),
});
export type FollowupInteraction = z.infer<typeof followupInteractionSchema>;

export function isFollowupInteraction(raw: unknown): boolean {
  const parsed = z
    .object({ data: z.object({ custom_id: z.string() }) })
    .safeParse(raw);
  return parsed.success && parsed.data.data.custom_id.startsWith("rnext:");
}

export async function validateFollowupSource(
  input: FollowupInteraction,
  database: PrismaClient | import("@prisma/client").Prisma.TransactionClient,
) {
  const settings = raidDiscordSettings();
  const id = z.uuid().parse(input.data.custom_id.split(":")[1]);
  const invite = await database.foreverRaidFollowupInvitation.findUnique({
    where: { id },
  });
  if (
    !settings ||
    input.application_id !== settings.applicationId ||
    input.message.author.id !== settings.applicationId ||
    input.user.bot ||
    !invite ||
    invite.discordId !== input.user.id ||
    invite.channelId !== input.channel_id ||
    invite.messageId !== input.message.id ||
    invite.deliveryStatus !== "sent"
  )
    throw new HttpError(
      403,
      "Use your original next-raid invitation from this bot.",
    );
  return invite;
}

export async function followupInteraction(
  raw: unknown,
  database: PrismaClient = db,
): Promise<NativeAcknowledgement> {
  const token = z
    .object({ token: z.string().min(10).max(1024) })
    .parse(raw).token;
  const input = followupInteractionSchema.parse(raw);
  const hash = jsonChecksum(input);
  return database.$transaction(
    async (client) => {
      await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"raid-native:" + input.id}, 0))`;
      const previous = await client.foreverRaidInteraction.findUnique({
        where: { id: input.id },
      });
      if (previous) {
        if (
          previous.actorId !== input.user.id ||
          previous.requestHash !== hash ||
          previous.expiresAt <= new Date()
        )
          throw new HttpError(
            409,
            "This interaction does not match its saved request.",
          );
        return nativeAcknowledgementSchema.parse(previous.response);
      }
      await validateFollowupSource(input, client);
      await rateLimit(`raid-followup-reply:${input.user.id}`, 60, 60, client);
      const response: NativeAcknowledgement = { type: 6 };
      await client.foreverRaidNativeWork.create({
        data: {
          id: input.id,
          actorId: input.user.id,
          input,
          tokenCipher: encryptToken(token, nativeTokenKey(), input.id),
          expiresAt: new Date(Date.now() + 14 * 60000),
        },
      });
      await client.foreverRaidInteraction.create({
        data: {
          id: input.id,
          actorId: input.user.id,
          requestHash: hash,
          response,
          expiresAt: new Date(Date.now() + 86400000),
        },
      });
      return response;
    },
    { timeout: 2000, maxWait: 300 },
  );
}
