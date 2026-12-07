import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { reserveGroupsSchema } from "../lib/raids/reserve-groups";
import { eventActionSchema } from "../lib/raids/contracts";

test("reserve groups allow empty groups and five substitutes without duplicate players", (): void => {
  assert.deepEqual(reserveGroupsSchema.parse([]), []);
  const group = { id: randomUUID(), signupIds: ["a", "b", "c", "d", "e"] };
  assert.deepEqual(reserveGroupsSchema.parse([group, { id: randomUUID(), signupIds: [] }])[0], group);
  for (const invalid of [
    [{ ...group, signupIds: [...group.signupIds, "f"] }],
    [group, group],
    [group, { id: randomUUID(), signupIds: ["a"] }],
    [{ ...group, signupIds: ["a", "a"] }],
    [{ id: "invalid", signupIds: [] }],
    Array.from({ length: 21 }, () => ({ id: randomUUID(), signupIds: [] })),
  ]) assert.equal(reserveGroupsSchema.safeParse(invalid).success, false);
});

test("roster removal and reserve edits require versioned strict commands", (): void => {
  const remove = { action: "remove_from_roster", version: 3, signupId: "signup" };
  assert.deepEqual(eventActionSchema.parse(remove), remove);
  assert.equal(eventActionSchema.safeParse({ ...remove, status: "withdrawn" }).success, false);
  assert.equal(eventActionSchema.safeParse({ ...remove, version: 0 }).success, false);
  assert.equal(eventActionSchema.safeParse({ ...remove, signupId: "" }).success, false);
  assert.equal(eventActionSchema.safeParse({ action: "set_reserve_groups", version: 1, groups: [{ id: randomUUID(), signupIds: [] }] }).success, true);
});
