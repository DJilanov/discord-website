import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import { HttpError } from "@/lib/security";
import {
  eventSchema,
  storedCharacterSchema,
  type MemberIdentity,
  type EventInput,
} from "./contracts";
import { raidService } from "./service";
import { jsonChecksum } from "./json";
import { hasConfirmedRaidClear } from "./results-contracts";
import { raidResultsConfig, type RaidResultsConfig } from "./results-config";
import { validateEvent } from "./policy";
import { followupEventInput } from "./followup-plan";
import { nextWeeklyRaidStart } from "./time";
import {
  followupRequestSchema,
  followupViewSchema,
  type FollowupView,
} from "./followup-contracts";

async function sourceRaid(
  member: MemberIdentity,
  id: string,
  database: PrismaClient,
) {
  const event = await raidService(database).get(member, id);
  if (!event.isOrganizer)
    throw new HttpError(
      403,
      "Only this raid's organizer can schedule its next run.",
    );
  const source = await database.foreverRaidEvent.findUniqueOrThrow({
    where: { id },
    include: {
      discordPost: true,
      result: true,
      signups: { where: { status: "accepted" }, include: { member: true } },
    },
  });
  const excluded = await database.foreverRaidRosterInvitation.findMany({
    where: { eventId: id, state: { in: ["declined", "revoked"] } },
    select: { signupId: true },
  });
  const excludedIds = new Set(excluded.map((row) => row.signupId));
  return {
    event,
    source,
    recipients: source.signups.filter(
      (signup) => signup.member.active && !excludedIds.has(signup.id),
    ),
  };
}

function available(
  source: Awaited<ReturnType<typeof sourceRaid>>["source"],
  config: RaidResultsConfig | null,
): boolean {
  return Boolean(
    config &&
    source.status === "finished" &&
    hasConfirmedRaidClear(source.result?.published) &&
    source.discordPost?.guildId === config.guildId &&
    source.discordPost.visibility === "community" &&
    source.discordPost.approvedAt &&
    source.discordPost.messageId,
  );
}

export async function getRaidFollowup(
  member: MemberIdentity,
  id: string,
  database: PrismaClient = db,
  configuration?: RaidResultsConfig | null,
): Promise<FollowupView> {
  const { event, source, recipients } = await sourceRaid(member, id, database);
  const config =
    configuration === undefined ? await raidResultsConfig() : configuration;
  const row = await database.foreverRaidFollowup.findUnique({
    where: { sourceEventId: id },
  });
  const input = row ? eventSchema.parse(row.input) : null;
  const invitations = row
    ? await database.foreverRaidFollowupInvitation.findMany({
        where: { followupId: row.id },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })
    : [];
  return followupViewSchema.parse({
    available: available(source, config),
    defaultLocalStart: nextWeeklyRaidStart(event.startsAt, event.region),
    eligiblePlayers: recipients.length,
    run:
      row && input
        ? {
            id: row.id,
            eventId: row.targetEventId,
            title: input.title,
            localStart: input.localStart,
            publication: row.publicationStatus,
            recipients: invitations.map((invite) => ({
              id: invite.id,
              name: storedCharacterSchema.parse(invite.character).name,
              state: invite.state,
              delivery: invite.deliveryStatus,
            })),
          }
        : null,
  });
}

export async function createRaidFollowup(
  member: MemberIdentity,
  id: string,
  raw: unknown,
  database: PrismaClient = db,
  configuration?: RaidResultsConfig | null,
  createEvent: (actor: MemberIdentity, input: EventInput) => Promise<string> = (
    actor,
    input,
  ) =>
    raidService(database, undefined, { deferDiscordPublication: true }).create(
      actor,
      input,
    ),
): Promise<FollowupView> {
  const request = followupRequestSchema.parse(raw);
  const { event, source, recipients } = await sourceRaid(member, id, database);
  const config =
    configuration === undefined ? await raidResultsConfig() : configuration;
  if (!available(source, config) || !config)
    throw new HttpError(
      409,
      "Finish this raid with a published full clear before scheduling its next run.",
    );
  const hash = jsonChecksum({
    title: request.title,
    localStart: request.localStart,
  });
  const row = await database.$transaction(async (client) => {
    await client.$queryRaw`SELECT "id" FROM "ForeverRaidEvent" WHERE "id" = ${id} FOR UPDATE`;
    const previous = await client.foreverRaidFollowup.findUnique({
      where: { sourceEventId: id },
    });
    if (previous) {
      if (previous.actorId !== member.id || previous.requestHash !== hash)
        throw new HttpError(
          409,
          "A next run is already being scheduled. Open it to change its date instead of creating a duplicate.",
        );
      return previous;
    }
    const current = await client.foreverRaidEvent.findUniqueOrThrow({
      where: { id },
    });
    if (
      current.version !== request.sourceVersion ||
      current.status !== "finished"
    )
      throw new HttpError(
        409,
        "This raid changed. Reload before scheduling its next run.",
      );
    const followupId = randomUUID();
    const input = followupEventInput(
      {
        ...event,
        admission: eventSchema.shape.admission.parse(event.admission),
        region: eventSchema.shape.region.parse(event.region),
        faction: eventSchema.shape.faction.parse(event.faction),
        ruleset: eventSchema.shape.ruleset.parse(event.ruleset),
        catalogId: event.catalog?.id ?? null,
        reserveLimits: event.reserveLimits ?? null,
        startsAt: source.startsAt,
        endsAt: source.endsAt,
        signupClosesAt: source.signupClosesAt,
        reservesCloseAt: source.reservesCloseAt,
      },
      followupId,
      request.title,
      request.localStart,
      null,
    );
    const times = validateEvent(input, new Date());
    if (times.startsAt <= source.endsAt)
      throw new HttpError(400, "Choose a date after the previous run ends.");
    const saved = await client.foreverRaidFollowup.create({
      data: {
        id: followupId,
        sourceEventId: id,
        actorId: member.id,
        requestHash: hash,
        input,
      },
    });
    for (const signup of recipients) {
      const inviteId = randomUUID();
      await client.foreverRaidFollowupInvitation.create({
        data: {
          id: inviteId,
          followupId,
          memberId: signup.memberId,
          discordId: signup.member.discordId,
          characterId: signup.characterId,
          character: storedCharacterSchema.parse(signup.character),
          role: signup.role,
          nonce: `next-${inviteId.replaceAll("-", "").slice(0, 20)}`,
          deliveryStatus: signup.rosterDirectMessages ? "pending" : "skipped",
          lastError: signup.rosterDirectMessages
            ? null
            : "private_messages_disabled",
        },
      });
    }
    return saved;
  });
  if (!row.targetEventId) {
    // Both stages are durable: retrying after a network/process failure resumes
    // the same event request and never creates another weekly run.
    const targetId = await createEvent(member, eventSchema.parse(row.input));
    await database.foreverRaidFollowup.update({
      where: { id: row.id },
      data: { targetEventId: targetId },
    });
  }
  return getRaidFollowup(member, id, database, config);
}

export async function retryRaidFollowupInvitations(
  member: MemberIdentity,
  id: string,
  database: PrismaClient = db,
): Promise<FollowupView> {
  await sourceRaid(member, id, database);
  const row = await database.foreverRaidFollowup.findUnique({
    where: { sourceEventId: id },
  });
  if (!row?.targetEventId)
    throw new HttpError(409, "Schedule the next run first.");
  const target = await raidService(database).get(member, row.targetEventId);
  if (
    target.status !== "open" ||
    Date.parse(target.signupClosesAt) <= Date.now()
  )
    throw new HttpError(409, "The next raid is no longer accepting signups.");
  await database.foreverRaidFollowup.updateMany({
    where: { id: row.id, publicationStatus: "blocked" },
    data: {
      publicationStatus: "pending",
      publicationError: null,
      publicationNextAttemptAt: new Date(),
    },
  });
  await database.foreverRaidFollowupInvitation.updateMany({
    where: {
      followupId: row.id,
      state: "pending",
      deliveryStatus: { in: ["blocked", "failed"] },
    },
    data: {
      deliveryStatus: "pending",
      attempts: 0,
      lastError: null,
      nextAttemptAt: new Date(),
      leaseId: null,
      leaseUntil: null,
    },
  });
  return getRaidFollowup(member, id, database);
}
