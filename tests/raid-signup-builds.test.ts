import assert from "node:assert/strict";
import { test } from "node:test";
import { assignedBuild, buildKey, buildMetadata, buildOptionsSchema, lootBuild, lootOverrideSchema, lootRole, offeredBuilds, optionsMatchClass } from "../lib/raids/signup-builds";
import { analyzeRosterComposition } from "../lib/raids/composition";
import { buildRosterParties } from "../lib/raids/roster-layout";
import type { SignupView } from "../lib/raids/contracts";

const options = buildOptionsSchema.parse({ preferred: { specialization: "Enhancement", role: "damage" }, alternatives: [{ specialization: "Restoration", role: "healer" }] });
const signup: SignupView = { id: "flexible-shaman", character: { game: "forever", realm: "", name: "Flexible Shaman", className: "Shaman", specialization: "Enhancement", faction: "Alliance", region: "EU", ruleset: "PvP" }, role: "damage", status: "bench", isMine: false, reserves: [], buildOptions: options };

test("offered builds preserve one primary choice and reject duplicates and unbounded lists", (): void => {
  assert.equal(optionsMatchClass(options, "Shaman"), true);
  assert.equal(optionsMatchClass(options, "Warrior"), false);
  assert.equal(buildOptionsSchema.safeParse({ ...options, alternatives: [options.preferred] }).success, false);
  assert.equal(buildOptionsSchema.safeParse({ ...options, alternatives: [...options.alternatives, ...options.alternatives] }).success, false);
  assert.equal(buildOptionsSchema.safeParse({ ...options, alternatives: Array(9).fill(options.alternatives[0]) }).success, false);
});

test("Feral tank and Feral DPS are distinct valid choices", (): void => {
  const feral = buildOptionsSchema.parse({ preferred: { specialization: "Feral", role: "damage" }, alternatives: [{ specialization: "Feral", role: "tank" }] });
  assert.equal(optionsMatchClass(feral, "Druid"), true);
  assert.notEqual(buildKey(feral.preferred), buildKey(feral.alternatives[0]));
});

test("assignment and loot follow the actual raid build while preference remains unchanged", (): void => {
  const healer = { ...signup, role: "healer", character: { ...signup.character, specialization: "Restoration" } };
  assert.deepEqual(assignedBuild(healer), options.alternatives[0]);
  assert.deepEqual(lootBuild(healer), options.alternatives[0]);
  assert.equal(lootRole(healer), "healer");
  assert.deepEqual(offeredBuilds(healer), [options.preferred, ...options.alternatives]);
  const exception = { ...healer, lootOverride: { ...options.preferred, reason: "Agreed before roster confirmation" } };
  assert.deepEqual(lootBuild(exception), options.preferred);
  assert.equal(lootRole(exception), "damage");
  assert.equal(lootOverrideSchema.safeParse({ ...options.preferred, reason: "" }).success, false);
  assert.equal(buildMetadata(exception).lootException, "Agreed before roster confirmation");
});

test("legacy and primary-only signups keep their existing invitation terms", (): void => {
  const legacy = { ...signup, buildOptions: null };
  assert.deepEqual(offeredBuilds(legacy), [options.preferred]);
  assert.deepEqual(buildMetadata(legacy), {});
  assert.deepEqual(buildMetadata({ ...signup, buildOptions: { preferred: options.preferred, alternatives: [] } }), {});
});

test("a waiting player can fill an off-spec gap but appears only once in suggestions", (): void => {
  const selected = Array.from({ length: 4 }, (_, index) => ({ ...signup, id: `selected-${index}`, buildOptions: null, status: "accepted", partyIndex: 0, slotIndex: index }));
  const report = analyzeRosterComposition("forever", buildRosterParties(selected, 5), { tank: 0, healer: 1, damage: 4 }, [...selected, signup]);
  const candidates = report.availableCandidates.filter((candidate) => candidate.signupId === signup.id);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].role, "healer");
  assert.equal(candidates[0].specialization, "Restoration");
  assert.equal(signup.role, "damage");
});

test("off-spec suggestions respect reserved class and role positions", (): void => {
  const report = analyzeRosterComposition("forever", buildRosterParties([], 1), { tank: 0, healer: 1, damage: 0 }, [signup], [{ partyIndex: 0, slotIndex: 0, className: "Shaman", role: "healer" }]);
  assert.equal(report.availableCandidates[0]?.role, "healer");
  assert(report.recruitment.every((candidate) => candidate.className === "Shaman" && candidate.role === "healer"));
});
