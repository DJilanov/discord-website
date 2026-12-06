import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { raidService } from "./service";
import { followupTermsHash } from "./followup-plan";
import { followupInvitationMessage } from "./followup-message";
import { raidDestinationForPost } from "./discord-settings";
import {
  RosterDeliveryError,
  rosterDeliveryTransport,
  type RosterDeliveryTransport,
} from "./roster-confirmation-delivery";

export async function deliverRaidFollowupInvitation(
  database: PrismaClient = db,
  transport: RosterDeliveryTransport = rosterDeliveryTransport(),
): Promise<number> {
  const leaseId = randomUUID();
  const invite = await database.$transaction(async (client) => {
    const [row] = await client.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "ForeverRaidFollowupInvitation"
      WHERE "deliveryStatus" IN ('pending','sending','uncertain')
      AND "nextAttemptAt" <= NOW() AND ("leaseUntil" IS NULL OR "leaseUntil" < NOW())
      ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1`;
    if (!row) return null;
    return client.foreverRaidFollowupInvitation.update({
      where: { id: row.id },
      data: {
        deliveryStatus: "sending",
        attempts: { increment: 1 },
        leaseId,
        leaseUntil: new Date(Date.now() + 45000),
      },
    });
  });
  if (!invite) return 0;
  const owned = { id: invite.id, leaseId };
  let sending = false;
  try {
    const followup = await database.foreverRaidFollowup.findUniqueOrThrow({
      where: { id: invite.followupId },
    });
    if (!followup.targetEventId) {
      await database.foreverRaidFollowupInvitation.updateMany({
        where: owned,
        data: {
          deliveryStatus: "pending",
          attempts: { decrement: 1 },
          nextAttemptAt: new Date(Date.now() + 15000),
          leaseId: null,
          leaseUntil: null,
        },
      });
      return 1;
    }
    const [event, member] = await Promise.all([
      database.foreverRaidEvent.findUniqueOrThrow({
        where: { id: followup.targetEventId },
        include: { discordPost: true },
      }),
      database.foreverMember.findUnique({ where: { id: invite.memberId } }),
    ]);
    if (
      invite.state !== "pending" ||
      event.status !== "open" ||
      event.signupClosesAt <= new Date()
    ) {
      await database.foreverRaidFollowupInvitation.updateMany({
        where: owned,
        data: { deliveryStatus: "cancelled", leaseId: null, leaseUntil: null },
      });
      return 1;
    }
    if (!member?.active || member.discordId !== invite.discordId)
      throw new RosterDeliveryError(403);
    const signup = await database.foreverRaidSignup.findUnique({
      where: {
        eventId_memberId: { eventId: event.id, memberId: invite.memberId },
      },
    });
    if (
      signup &&
      ["accepted", "registered", "pending", "bench"].includes(signup.status)
    ) {
      await database.foreverRaidFollowupInvitation.updateMany({
        where: owned,
        data: {
          state: "signed_up",
          deliveryStatus: "cancelled",
          repliedAt: new Date(),
          leaseId: null,
          leaseUntil: null,
        },
      });
      return 1;
    }
    const post = event.discordPost;
    if (!post?.approvedAt || !post.messageId || !raidDestinationForPost(post)) {
      if (
        post?.status === "blocked" ||
        post?.lastError === "discord_post_removed"
      )
        throw new RosterDeliveryError(403);
      await database.foreverRaidFollowupInvitation.updateMany({
        where: owned,
        data: {
          deliveryStatus: "pending",
          attempts: { decrement: 1 },
          nextAttemptAt: new Date(Date.now() + 15000),
          leaseId: null,
          leaseUntil: null,
        },
      });
      return 1;
    }
    const membership = await transport.membership(
      invite.discordId,
      post.guildId,
    );
    if (membership !== "member")
      throw new RosterDeliveryError(membership === "not_member" ? 403 : 503);
    const view = await raidService(database).get(member, event.id);
    const message = followupInvitationMessage(invite, view);
    const channelId =
      invite.channelId ?? (await transport.open(invite.discordId));
    const termsHash =
      (invite.lastError === "send_started" || invite.messageId) &&
      invite.termsHash
        ? invite.termsHash
        : followupTermsHash(view);
    await database.foreverRaidFollowupInvitation.updateMany({
      where: owned,
      data: { channelId, termsHash },
    });
    const recovered =
      invite.attempts > 1
        ? await transport.find(channelId, invite.nonce)
        : null;
    let messageId = invite.messageId ?? recovered;
    if (!messageId && invite.lastError === "send_started") {
      await database.foreverRaidFollowupInvitation.updateMany({
        where: owned,
        data: {
          deliveryStatus: "uncertain",
          leaseId: null,
          leaseUntil: null,
          nextAttemptAt: new Date(Date.now() + 86400000),
          lastError: "send_started",
        },
      });
      return 1;
    }
    if (!messageId) {
      await database.foreverRaidFollowupInvitation.updateMany({
        where: owned,
        data: { lastError: "send_started" },
      });
      sending = true;
      messageId = await transport.send(channelId, message, invite.nonce);
    }
    await database.foreverRaidFollowupInvitation.updateMany({
      where: owned,
      data: {
        deliveryStatus: "sent",
        channelId,
        messageId,
        termsHash,
        leaseId: null,
        leaseUntil: null,
        lastError: null,
      },
    });
  } catch (error: unknown) {
    const blocked =
      error instanceof RosterDeliveryError &&
      (error.code === 50007 || [403, 404].includes(error.status));
    const uncertain =
      invite.lastError === "send_started" ||
      (sending &&
        (!(error instanceof RosterDeliveryError) || error.status >= 500));
    const permanent =
      error instanceof RosterDeliveryError && [400, 401].includes(error.status);
    await database.foreverRaidFollowupInvitation.updateMany({
      where: owned,
      data: {
        deliveryStatus: uncertain
          ? "uncertain"
          : blocked
            ? "blocked"
            : permanent || invite.attempts >= 5
              ? "failed"
              : "pending",
        leaseId: null,
        leaseUntil: null,
        nextAttemptAt: new Date(
          Date.now() +
            (error instanceof RosterDeliveryError
              ? error.retryAfter * 1000
              : 30000),
        ),
        lastError: uncertain
          ? "send_started"
          : blocked
            ? "dm_unavailable"
            : error instanceof RosterDeliveryError
              ? `discord_${error.status}`
              : "delivery_retry",
      },
    });
  }
  return 1;
}

export async function runRaidFollowupInvitations(
  database: PrismaClient = db,
  transport: RosterDeliveryTransport = rosterDeliveryTransport(),
): Promise<void> {
  for (let count = 0; count < 5; count++) {
    if (!(await deliverRaidFollowupInvitation(database, transport))) break;
  }
}
