import { eventSchema, type EventInput, type EventSettings } from "./contracts";
import type { SlotRequirement } from "./slot-requirements";
import { jsonChecksum } from "./json";

interface FollowupSource extends Omit<
  EventSettings,
  | "localStart"
  | "durationMinutes"
  | "signupMinutesBefore"
  | "reserveMinutesBefore"
> {
  slotRequirements?: SlotRequirement[];
  startsAt: Date;
  endsAt: Date;
  signupClosesAt: Date;
  reservesCloseAt: Date;
}

export function followupEventInput(
  source: FollowupSource,
  requestKey: string,
  title: string,
  localStart: string,
  discordChannelId: string | null,
): EventInput {
  return eventSchema.parse({
    requestKey,
    title,
    localStart,
    discordChannelId,
    confirmDiscordPublication: true,
    game: source.game,
    realm: source.realm,
    eventType: source.eventType,
    raidName: source.raidName,
    region: source.region,
    faction: source.faction,
    ruleset: source.ruleset,
    description: source.description,
    leaderName: source.leaderName,
    assistantName: source.assistantName,
    durationMinutes: Math.round(
      (source.endsAt.getTime() - source.startsAt.getTime()) / 60000,
    ),
    signupMinutesBefore: Math.max(
      0,
      Math.round(
        (source.startsAt.getTime() - source.signupClosesAt.getTime()) / 60000,
      ),
    ),
    reserveMinutesBefore: Math.max(
      0,
      Math.round(
        (source.startsAt.getTime() - source.reservesCloseAt.getTime()) / 60000,
      ),
    ),
    capacity: source.capacity,
    ...(source.slotRequirements?.length ? {slotRequirements:source.slotRequirements}: {}),
    roleCaps: source.roleCaps,
    admission: source.admission,
    catalogId: source.catalogId,
    reserveLimit: source.reserveLimit,
    reserveLimits: source.reserveLimits,
    allowDuplicates: source.allowDuplicates,
    hardReserves: source.hardReserves,
  });
}

export function followupTermsHash(event: {
  policyChecksum?: string;
  title: string;
  startsAt: string;
  endsAt: string;
  signupClosesAt: string;
}): string {
  return jsonChecksum({
    policy: event.policyChecksum,
    title: event.title,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    signupClosesAt: event.signupClosesAt,
  });
}
