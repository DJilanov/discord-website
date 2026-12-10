import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { raidAudienceIncludes } from "./access";
import { raidDestinationForPost } from "./discord-settings";
import { jsonChecksum } from "./json";
import {
  preparationSchema,
  type RosterOffer,
} from "./roster-confirmation-contracts";
import {
  lockRosterEvent,
  queueRosterNotification,
  rosterJson,
  rosterOffer,
  rosterTerms,
  sameRosterAttendance,
} from "./roster-confirmations";

export async function syncPublishedRoster(
  eventId: string,
  database: PrismaClient = db,
  now = new Date(),
): Promise<number> {
  if (process.env.RAID_ROSTER_NEW_SENDS_ENABLED === "false") return 0;
  return database.$transaction(
    async (client): Promise<number> => {
      const event = await lockRosterEvent(client, eventId);
      if (
        event.status !== "open" ||
        event.snapshot ||
        event.startsAt <= now ||
        !event.organizer.active
      )
        return 0;
      const previous = await client.foreverRaidRosterPublication.findFirst({
        where: { eventId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
      const post = event.discordPost;
      if (
        !previous ||
        !post?.messageId ||
        !raidDestinationForPost(post) ||
        post.lastError === "discord_post_removed"
      )
        return 0;
      const selected = event.signups.filter(
        (signup) => signup.status === "accepted",
      );
      const invitations = await client.foreverRaidRosterInvitation.findMany({
        where: { eventId },
      });
      const changes: Array<{
        signupId: string;
        discordId: string;
        offer: RosterOffer;
        termsHash: string;
      }> = [];
      for (const signup of selected) {
        if (
          !signup.member.active ||
          !raidAudienceIncludes(event, signup.member.discordId)
        )
          continue;
        const offer = rosterOffer(event, signup),
          termsHash = rosterTerms(offer, post.guildId);
        const prior = invitations.find(
          (invitation) => invitation.signupId === signup.id,
        );
        if (
          prior && sameRosterAttendance(prior, offer, post.guildId) &&
          ["pending", "confirmed", "manual", "expired"].includes(prior.state)
        )
          continue;
        changes.push({
          signupId: signup.id,
          discordId: signup.member.discordId,
          offer,
          termsHash,
        });
      }
      if (!changes.length) return 0;
      // Keep existing players' reply deadlines; only new/revised offers get a new publication.
      const deadline =
        previous.deadline > now && previous.deadline < event.startsAt
          ? previous.deadline
          : new Date(
              Math.min(
                event.signupClosesAt.getTime(),
                event.startsAt.getTime() - 1000,
              ),
            );
      if (deadline <= now) return 0;
      const preparation = preparationSchema.parse(previous.preparation);
      const publication = await client.foreverRaidRosterPublication.create({
        data: {
          eventId,
          actorId: "system:roster-sync",
          requestKey: randomUUID(),
          requestHash: jsonChecksum({
            previous: previous.id,
            changes,
            deadline: deadline.toISOString(),
          }),
          deadline,
          preparation: rosterJson(preparation),
          roster: rosterJson(
            selected.map((signup) => ({
              signupId: signup.id,
              offer: rosterOffer(event, signup),
            })),
          ),
        },
      });
      for (const change of changes) {
        const invitation = await client.foreverRaidRosterInvitation.upsert({
          where: { eventId_signupId: { eventId, signupId: change.signupId } },
          create: {
            eventId,
            publicationId: publication.id,
            signupId: change.signupId,
            discordId: change.discordId,
            guildId: post.guildId,
            sourceChannelId: post.channelId,
            sourceMessageId: post.messageId,
            termsHash: change.termsHash,
            offer: rosterJson(change.offer),
          },
          update: {
            publicationId: publication.id,
            discordId: change.discordId,
            guildId: post.guildId,
            sourceChannelId: post.channelId,
            sourceMessageId: post.messageId,
            termsHash: change.termsHash,
            offer: rosterJson(change.offer),
            state: "pending",
            repliedAt: null,
            version: { increment: 1 },
            updatedAt: now,
          },
        });
        await queueRosterNotification(client, invitation, "invitation");
      }
      await client.foreverRaidAudit.create({
        data: {
          eventId,
          actorId: "system:roster-sync",
          action: "roster_synchronized",
          details: {
            sourcePublicationId: previous.id,
            publicationId: publication.id,
            signupIds: changes.map((change) => change.signupId),
          },
        },
      });
      await client.foreverRaidEvent.update({
        where: { id: eventId },
        data: { version: { increment: 1 } },
      });
      return changes.length;
    },
    { timeout: 15000 },
  );
}

export async function syncPublishedRosters(
  database: PrismaClient = db,
): Promise<number> {
  if (process.env.RAID_ROSTER_NEW_SENDS_ENABLED === "false") return 0;
  const now = new Date();
  const events = await database.foreverRaidEvent.findMany({
    where: {
      status: "open",
      startsAt: { gt: now },
      organizer: { active: true },
    },
    select: { id: true },
    orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    take: 100,
  });
  const publications = await database.foreverRaidRosterPublication.findMany({
    where: { eventId: { in: events.map((event) => event.id) } },
    distinct: ["eventId"],
    select: { eventId: true },
  });
  let updated = 0;
  for (const publication of publications) {
    try {
      updated += await syncPublishedRoster(publication.eventId, database, now);
    } catch (error: unknown) {
      console.error(
        `Automatic roster update held for ${publication.eventId} (${error instanceof Error ? error.name : "UnknownError"}); retrying next cycle.`,
      );
    }
  }
  return updated;
}
