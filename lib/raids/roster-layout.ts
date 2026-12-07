import type { SignupView } from "./contracts";
import { findRosterSeat, requirementMatches, type SlotRequirement } from "./slot-requirements";

export const RAID_PARTY_SIZE = 5;

export interface RosterParty {
  index: number;
  capacity: number;
  signups: SignupView[];
}

export interface RosterAssignment {
  signupId: string;
  partyIndex: number;
  slotIndex: number;
}

export function raidPartyCount(capacity: number, accepted = 0): number {
  return Math.max(1, Math.ceil(Math.max(capacity, accepted) / RAID_PARTY_SIZE));
}

export function buildRosterParties(
  signups: SignupView[],
  capacity: number,
  requirements: readonly SlotRequirement[] = [],
): RosterParty[] {
  const accepted = signups.filter((signup) => signup.status === "accepted");
  const count = raidPartyCount(capacity, accepted.length);
  const slots = Array.from({ length: count }, () =>
    Array<SignupView | null>(RAID_PARTY_SIZE).fill(null),
  );
  const unassigned: SignupView[] = [];

  for (const signup of accepted) {
    const party = signup.partyIndex;
    const slot = signup.slotIndex;
    if (
      typeof party === "number" &&
      typeof slot === "number" &&
      party >= 0 &&
      party < count &&
      slot >= 0 &&
      slot < RAID_PARTY_SIZE &&
      slots[party][slot] === null
    ) {
      slots[party][slot] = signup;
    } else {
      unassigned.push(signup);
    }
  }

  for (const signup of unassigned) {
    if (requirements.length) {
      const position = findRosterSeat(capacity, slots.flatMap((rows) => rows.filter((row): row is SignupView => row !== null)), requirements, {className:signup.character.className,role:signup.role});
      if (position) slots[position.partyIndex][position.slotIndex] = {...signup,...position};
      continue;
    }
    const party = slots.find((candidate) => candidate.includes(null));
    if (!party) break;
    party[party.indexOf(null)] = signup;
  }

  return slots.map((partySlots, index) => ({
    index,
    capacity: Math.min(
      RAID_PARTY_SIZE,
      Math.max(0, capacity - index * RAID_PARTY_SIZE),
    ),
    signups: partySlots.flatMap((signup, slotIndex) =>
      signup ? [{ ...signup, partyIndex: index, slotIndex }] : [],
    ),
  }));
}

export function rosterAssignments(
  parties: readonly RosterParty[],
  requirements: readonly SlotRequirement[] = [],
): RosterAssignment[] {
  if (requirements.length) return parties.flatMap((party) => {
    const remaining = [...party.signups];
    const assigned = new Map<number, SignupView>();
    for (const requirement of requirements.filter((row) => row.partyIndex === party.index).sort((a,b)=>Number(b.role!==null)-Number(a.role!==null))) {
      let index = remaining.findIndex((signup) => signup.slotIndex === requirement.slotIndex && signup.partyIndex === party.index && requirementMatches(requirement,{className:signup.character.className,role:signup.role}));
      if (index < 0) index = remaining.findIndex((signup) => requirementMatches(requirement,{className:signup.character.className,role:signup.role}));
      if (index >= 0) assigned.set(requirement.slotIndex,remaining.splice(index,1)[0]);
    }
    for (let slot = 0; slot < party.capacity && remaining.length; slot++) {
      if (!assigned.has(slot) && !requirements.some((row) => row.partyIndex === party.index && row.slotIndex === slot)) assigned.set(slot,remaining.shift()!);
    }
    // Keep an invalid move visible to server validation rather than dropping a player.
    for (let slot = 0; remaining.length; slot++) if (!assigned.has(slot)) assigned.set(slot,remaining.shift()!);
    return [...assigned].map(([slotIndex,signup])=>({signupId:signup.id,partyIndex:party.index,slotIndex})).sort((a,b)=>a.slotIndex-b.slotIndex);
  });
  return parties.flatMap((party) =>
    party.signups.map((signup, slotIndex) => ({
      signupId: signup.id,
      partyIndex: party.index,
      slotIndex,
    })),
  );
}

export function sameRosterLayout(
  left: readonly RosterParty[],
  right: readonly RosterParty[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (party, index) =>
        party.signups.length === right[index]?.signups.length &&
        party.signups.every(
          (signup, slot) => signup.id === right[index]?.signups[slot]?.id,
        ),
    )
  );
}
