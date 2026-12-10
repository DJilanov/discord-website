import { test } from "node:test";
import assert from "node:assert/strict";
import {
  reserveQuota,
  reservePolicyLabel,
  reserveSnapshotMetadata,
} from "../lib/raids/loot-policy";
import {
  defaultRoleReserves,
  noReserveAwards,
  reserveAwardsSchema,
  MAX_SAVED_RESERVES,
} from "../lib/raids/reserve-awards";
import { eventActionSchema, reservesSchema } from "../lib/raids/contracts";
import { nativeStateSchema } from "../lib/raids/native-contracts";
import { rosterTerms } from "../lib/raids/roster-confirmations";
import { offerSchema } from "../lib/raids/roster-confirmation-contracts";

const policy = { reserveLimit: 3, reserveLimits: defaultRoleReserves };
test("Defaults award 2 DPS, 3 tank/healer/lead and exactly one consuming SR", () => {
  assert.equal(reserveQuota(policy, "damage"), 2);
  assert.equal(reserveQuota(policy, "tank"), 3);
  assert.equal(reserveQuota(policy, "healer"), 3);
  assert.equal(reserveQuota(policy, "damage", { isRaidLead: true }), 3);
  assert.equal(reserveQuota(policy, "tank", { isRaidLead: true }), 3);
  for (const role of ["damage", "tank", "healer"] as const)
    assert.equal(
      reserveQuota(policy, role, {
        reserveAwards: { ...noReserveAwards, consumables: true },
      }),
      role === "damage" ? 3 : 4,
    );
  assert.equal(
    reserveQuota(policy, "damage", {
      isRaidLead: true,
      reserveAwards: { ...noReserveAwards, consumables: true },
    }),
    4,
  );
  assert.match(reservePolicyLabel(policy), /Lead 3/);
  assert.deepEqual(
    reserveSnapshotMetadata({ reserveLimit: 2 }, "damage", {}),
    {},
  );
  assert.deepEqual(
    reserveSnapshotMetadata(policy, "damage", { isRaidLead: true }),
    { reserveAllowance: 3, isRaidLead: true, reserveAwards: null },
  );
  assert.equal(
    reserveQuota(policy, "damage", {
      reserveAwards: { ...noReserveAwards, bonus: 1, note: "" },
    }),
    3,
    "An incomplete reason must not crash the live allowance preview",
  );
});

test("Leader-set policy values and per-player bonuses compose without stacking leadership twice", () => {
  const custom = {
    reserveLimit: 5,
    reserveLimits: { tank: 1, healer: 2, damage: 4, lead: 5 },
  };
  const awards = {
    consumables: true,
    lead: true,
    bonus: 2,
    note: "Extra preparation",
  };
  assert.equal(reserveQuota(custom, "damage", { reserveAwards: awards }), 8);
  assert.equal(
    reserveQuota(custom, "damage", { isRaidLead: true, reserveAwards: awards }),
    8,
  );
  assert.equal(
    reserveQuota(policy, "participant", { reserveAwards: awards }),
    0,
  );
  assert.equal(
    reserveQuota({ reserveLimit: 0 }, "damage", { reserveAwards: awards }),
    0,
  );
  assert.equal(reserveQuota({ reserveLimit: 2 }, "damage"), 2);
});

test("Automatic consuming is opt-in, grants everyone exactly one bonus and persists in the validated policy", () => {
  const automatic = {
    reserveLimit: 3,
    reserveLimits: { ...defaultRoleReserves, autoConsumables: true },
  };
  for (const role of ["damage", "tank", "healer"] as const) {
    const expected = role === "damage" ? 3 : 4;
    assert.equal(reserveQuota(automatic, role), expected);
    assert.equal(
      reserveQuota(automatic, role, {
        reserveAwards: { ...noReserveAwards, consumables: true },
      }),
      expected,
    );
  }
  assert.equal(reserveQuota(automatic, "damage", { isRaidLead: true }), 4);
  assert.match(reservePolicyLabel(automatic), /consuming SR for everyone/);
  assert.equal(
    reserveQuota(
      {
        ...automatic,
        reserveLimits: { ...defaultRoleReserves, autoConsumables: false },
      },
      "damage",
    ),
    2,
  );
});

test("Award management validates bounded bonuses, reasons and explicit reserve clearing", () => {
  const input = {
    action: "set_reserve_awards",
    version: 1,
    signupId: "test",
    awards: noReserveAwards,
  };
  assert.equal(eventActionSchema.parse(input).action, "set_reserve_awards");
  for (const awards of [
    { ...noReserveAwards, bonus: -1 },
    { ...noReserveAwards, bonus: 11 },
    { ...noReserveAwards, bonus: 1.5 },
    { ...noReserveAwards, bonus: 1 },
    { ...noReserveAwards, consumables: "yes" },
    { ...noReserveAwards, extra: true },
  ])
    assert.equal(reserveAwardsSchema.safeParse(awards).success, false);
  assert(
    reserveAwardsSchema.safeParse({
      ...noReserveAwards,
      bonus: 1,
      note: "Leading",
    }).success,
  );
  const ids = Array.from(
    { length: MAX_SAVED_RESERVES },
    (_, index) => index + 1,
  );
  assert(reservesSchema.safeParse({ itemIds: ids }).success);
  assert(
    nativeStateSchema.safeParse({ mode: "reserves", itemIds: ids }).success,
  );
  assert(!reservesSchema.safeParse({ itemIds: [...ids, 100] }).success);
});

test("Personal SR awards preserve historical attendance terms while actual policy changes still differ", () => {
  const offer = offerSchema.parse({
    title: "Synthetic",
    game: "forever",
    raidName: "Synthetic raid",
    realm: "",
    character: {
      name: "Test Hero",
      game: "forever",
      realm: "",
      className: "Warrior",
      specialization: "Fury",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
    },
    role: "damage",
    startsAt: "2035-11-05T18:00:00Z",
    endsAt: "2035-11-05T20:00:00Z",
    organizerId: "organizer",
    organizerDiscordId: "1557000000000000001",
    description: "Synthetic rules",
    allowDuplicates: false,
    hardReserves: [],
    partyIndex: 0,
    leader: "Leader",
    discordUrl:
      "https://discord.com/channels/1411533815356194968/1557000000000000012/1557000000000000013",
    reserveLimit: 2,
    policyChecksum: "old-policy",
  });
  const original = rosterTerms(offer, "guild");
  assert.equal(
    rosterTerms({ ...offer, reserveLimit: 4, roleReserveLimit: 2 }, "guild"),
    original,
  );
  assert.notEqual(
    rosterTerms(
      {
        ...offer,
        reserveLimit: 4,
        roleReserveLimit: 2,
        policyChecksum: "new-policy",
      },
      "guild",
    ),
    original,
  );
  assert.notEqual(
    rosterTerms({ ...offer, roleReserveLimit: 3 }, "guild"),
    original,
  );
});
