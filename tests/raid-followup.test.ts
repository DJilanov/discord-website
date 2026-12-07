import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { nextWeeklyRaidStart } from "../lib/raids/time";
import {
  followupEventInput,
  followupTermsHash,
} from "../lib/raids/followup-plan";
import { followupRequestSchema } from "../lib/raids/followup-contracts";
import {
  followupInteractionSchema,
  isFollowupInteraction,
} from "../lib/raids/followup-interactions";

test("weekly defaults retain the raid's local time across daylight-saving changes", () => {
  assert.equal(
    nextWeeklyRaidStart("2027-03-21T19:00:00Z", "EU"),
    "2027-03-28T20:00",
  );
  assert.equal(
    nextWeeklyRaidStart("2027-10-24T18:00:00Z", "EU"),
    "2027-10-31T20:00",
  );
});

test("next-run creation copies leaders, preparation and loot settings with fresh dates", () => {
  const input = followupEventInput(
    {
      game: "forever",
      realm: "",
      eventType: "raid",
      title: "Previous run",
      raidName: "Hyjal Summit",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
      description: "MS > OS · tank HR · guild recipes",
      leaderName: "DJ",
      assistantName: "Psy",
      startsAt: new Date("2026-12-11T19:00Z"),
      endsAt: new Date("2026-12-11T21:00Z"),
      signupClosesAt: new Date("2026-12-11T18:30Z"),
      reservesCloseAt: new Date("2026-12-11T18:00Z"),
      slotRequirements:[{partyIndex:3,slotIndex:4,className:"Shaman",role:"healer"}],
      capacity: 20,
      roleCaps: { tank: 2, healer: 4, damage: 14 },
      admission: "open",
      catalogId: "catalog",
      reserveLimit: 2,
      reserveLimits: { tank: 2, healer: 1, damage: 1 },
      allowDuplicates: false,
      hardReserves: [123],
    },
    randomUUID(),
    "Next run",
    "2026-12-18T20:00",
    "1565932273944231957",
  );
  assert.equal(input.durationMinutes, 120);
  assert.deepEqual(input.slotRequirements,[{partyIndex:3,slotIndex:4,className:"Shaman",role:"healer"}]);
  assert.equal(input.signupMinutesBefore, 30);
  assert.equal(input.reserveMinutesBefore, 60);
  assert.equal(input.leaderName, "DJ");
  assert.equal(input.assistantName, "Psy");
  assert.deepEqual(input.hardReserves, [123]);
  assert.equal(input.confirmDiscordPublication, true);
  assert.equal("signups" in input, false);
});

test("one-click invitation terms change when the date or loot policy changes", () => {
  const event = {
    title: "Raid",
    policyChecksum: "old",
    startsAt: "2026-12-11T19:00Z",
    endsAt: "2026-12-11T21:00Z",
    signupClosesAt: "2026-12-11T18:30Z",
  };
  assert.notEqual(
    followupTermsHash(event),
    followupTermsHash({ ...event, policyChecksum: "new" }),
  );
  assert.notEqual(
    followupTermsHash(event),
    followupTermsHash({ ...event, startsAt: "2026-12-12T19:00Z" }),
  );
  assert.equal(
    followupRequestSchema.safeParse({
      title: "Raid",
      localStart: "2026-12-18T20:00",
      sourceVersion: 1,
      confirmInvites: false,
    }).success,
    false,
  );
});

test("next-run controls reject guild copies, malformed IDs and missing original messages", () => {
  const input = {
    id: "1557000000000000001",
    type: 3,
    application_id: "1554796912673169428",
    channel_id: "1557000000000000002",
    user: { id: "1557000000000000003" },
    message: {
      id: "1557000000000000004",
      author: { id: "1554796912673169428", bot: true },
    },
    data: { custom_id: `rnext:${randomUUID()}:join` },
  };
  assert.equal(isFollowupInteraction(input), true);
  assert.equal(followupInteractionSchema.safeParse(input).success, true);
  assert.equal(
    followupInteractionSchema.safeParse({
      ...input,
      guild_id: "1411533815356194968",
    }).success,
    false,
  );
  assert.equal(
    followupInteractionSchema.safeParse({ ...input, message: undefined })
      .success,
    false,
  );
  assert.equal(
    followupInteractionSchema.safeParse({
      ...input,
      data: { custom_id: "rnext:invalid:join" },
    }).success,
    false,
  );
});
