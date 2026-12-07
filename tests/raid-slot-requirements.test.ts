import { test } from "node:test";
import assert from "node:assert/strict";
import {
  findRosterSeat,
  unmetSlotRequirements,
  recruitmentNeeds,
  requirementMatches,
  requirementsWithinCapacity,
  slotRequirementsSchema,
  type SlotRequirement,
} from "../lib/raids/slot-requirements";
import {
  buildRosterParties,
  rosterAssignments,
} from "../lib/raids/roster-layout";
import type { SignupView } from "../lib/raids/contracts";

const required: SlotRequirement = {
  partyIndex: 0,
  slotIndex: 1,
  className: "Shaman",
  role: null,
};
function signup(
  id: string,
  slotIndex: number,
  className: "Warrior" | "Shaman" = "Warrior",
): SignupView {
  return {
    id,
    status: "accepted",
    partyIndex: 0,
    slotIndex,
    role: "damage",
    isMine: false,
    reserves: [],
    character: {
      name: id,
      className,
      specialization: className === "Shaman" ? "Enhancement" : "Fury",
      game: "forever",
      realm: "",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
    },
  };
}
test("class and optional role requirements validate unique in-range positions", () => {
  assert(slotRequirementsSchema.safeParse([required]).success);
  assert(!slotRequirementsSchema.safeParse([required, required]).success);
  assert(
    !slotRequirementsSchema.safeParse([{ ...required, className: "Invented" }])
      .success,
  );
  assert(!requirementsWithinCapacity([required], 1));
  assert(
    requirementsWithinCapacity(
      [{ ...required, partyIndex: 5, slotIndex: 1 }],
      27,
    ),
  );
  assert(requirementMatches(required, { className: "Shaman", role: "healer" }));
  assert(
    !requirementMatches(
      { ...required, role: "healer" },
      { className: "Shaman", role: "damage" },
    ),
  );
});
test("reserved places stay available to matching classes and never count as players", () => {
  const warrior = signup("Warrior", 0);
  assert.equal(
    findRosterSeat(2, [warrior], [required], {
      className: "Warrior",
      role: "damage",
    }),
    null,
  );
  assert.deepEqual(
    findRosterSeat(2, [warrior], [required], {
      className: "Shaman",
      role: "damage",
    }),
    { partyIndex: 0, slotIndex: 1 },
  );
  assert.equal(recruitmentNeeds([required], [warrior]), "1 Shaman · any role");
  assert.equal(
    unmetSlotRequirements([required], [warrior, signup("Shaman", 1, "Shaman")])
      .length,
    0,
  );
  assert.equal(
    unmetSlotRequirements(
      [required],
      [warrior, { ...signup("Shaman", 1, "Shaman"), status: "bench" }],
    ).length,
    1,
  );
});
test("matching candidates use reserved seats first and party preferences are respected", () => {
  assert.deepEqual(
    findRosterSeat(10, [], [{ ...required, partyIndex: 1 }], {
      className: "Shaman",
      role: "healer",
    }),
    { partyIndex: 1, slotIndex: 1 },
  );
  assert.deepEqual(
    findRosterSeat(
      10,
      [],
      [{ ...required, partyIndex: 1 }],
      { className: "Shaman", role: "healer" },
      undefined,
      0,
    ),
    { partyIndex: 0, slotIndex: 0 },
  );
  assert.deepEqual(
    findRosterSeat(
      5,
      [],
      [
        { ...required, slotIndex: 0 },
        { ...required, slotIndex: 1, role: "healer" },
      ],
      { className: "Shaman", role: "healer" },
    ),
    { partyIndex: 0, slotIndex: 1 },
  );
});
test("reordering preserves reserved holes and matching occupied places", () => {
  const a = signup("a", 0),
    b = signup("b", 2);
  const parties = buildRosterParties([a, b], 5, [required]);
  assert.deepEqual(
    rosterAssignments(parties, [required]).map((row) => row.slotIndex),
    [0, 2],
  );
  const shaman = signup("s", 1, "Shaman");
  const occupied = buildRosterParties([a, shaman, b], 5, [required]);
  const assignments = rosterAssignments(
    [{ ...occupied[0], signups: [b, a, shaman] }],
    [required],
  );
  assert.equal(assignments.find((row) => row.signupId === "s")?.slotIndex, 1);
  assert.equal(new Set(assignments.map((row) => row.slotIndex)).size, 3);
});
test("seat assignment remains bounded and unique across raid sizes", () => {
  for (const capacity of [1, 2, 5, 10, 20, 25, 40, 100]) {
    const requirements: SlotRequirement[] = [
      {
        ...required,
        partyIndex: Math.floor((capacity - 1) / 5),
        slotIndex: (capacity - 1) % 5,
      },
    ];
    const rows: Array<{
      id: string;
      status: string;
      partyIndex: number;
      slotIndex: number;
    }> = [];
    for (let i = 0; i < capacity - 1; i++) {
      const position = findRosterSeat(capacity, rows, requirements, {
        className: "Warrior",
        role: "damage",
      });
      assert(position);
      rows.push({ id: String(i), status: "accepted", ...position });
    }
    assert.equal(
      findRosterSeat(capacity, rows, requirements, {
        className: "Warrior",
        role: "damage",
      }),
      null,
    );
    const last = findRosterSeat(capacity, rows, requirements, {
      className: "Shaman",
      role: "damage",
    });
    assert(last);
    assert.equal(last.partyIndex * 5 + last.slotIndex, capacity - 1);
  }
});
