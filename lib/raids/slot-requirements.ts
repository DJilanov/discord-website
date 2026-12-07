import { z } from "zod";
import { classes } from "./specializations";

export const slotRequirementSchema = z
  .object({
    partyIndex: z.number().int().min(0).max(19),
    slotIndex: z.number().int().min(0).max(4),
    className: z.enum(classes),
    role: z.enum(["tank", "healer", "damage"]).nullable().default(null),
  })
  .strict();
export type SlotRequirement = z.infer<typeof slotRequirementSchema>;
export const slotRequirementsSchema = z
  .array(slotRequirementSchema)
  .max(100)
  .refine(
    (rows) =>
      new Set(rows.map((row) => `${row.partyIndex}:${row.slotIndex}`)).size ===
      rows.length,
    "Only one class requirement can occupy a slot.",
  );
export interface SeatPosition {
  partyIndex: number;
  slotIndex: number;
}
export interface SeatCandidate {
  className: string;
  role: string;
}
export interface SeatOccupant {
  id: string;
  status: string;
  partyIndex?: number | null;
  slotIndex?: number | null;
}
export function requirementAt(
  requirements: readonly SlotRequirement[],
  position: SeatPosition,
): SlotRequirement | undefined {
  return requirements.find(
    (row) =>
      row.partyIndex === position.partyIndex &&
      row.slotIndex === position.slotIndex,
  );
}
export function requirementMatches(
  requirement: SlotRequirement,
  candidate: SeatCandidate,
): boolean {
  return (
    requirement.className === candidate.className &&
    (requirement.role === null || requirement.role === candidate.role)
  );
}
export function requirementLabel(requirement: SlotRequirement): string {
  return `${requirement.className}${requirement.role ? ` · ${requirement.role === "damage" ? "DPS" : requirement.role}` : " · any role"}`;
}
export function requirementsWithinCapacity(
  requirements: readonly SlotRequirement[],
  capacity: number,
): boolean {
  return requirements.every(
    (row) => row.partyIndex * 5 + row.slotIndex < capacity,
  );
}
export function findRosterSeat(
  capacity: number,
  signups: readonly SeatOccupant[],
  requirements: readonly SlotRequirement[],
  candidate: SeatCandidate,
  excludeId?: string,
  preferredParty?: number,
): SeatPosition | null {
  const occupied = new Set(
    signups
      .filter((row) => row.id !== excludeId && row.status === "accepted")
      .map((row) => `${row.partyIndex}:${row.slotIndex}`),
  );
  const free: SeatPosition[] = [];
  for (let index = 0; index < capacity; index++) {
    const position = {
      partyIndex: Math.floor(index / 5),
      slotIndex: index % 5,
    };
    if (
      (preferredParty === undefined ||
        position.partyIndex === preferredParty) &&
      !occupied.has(`${position.partyIndex}:${position.slotIndex}`)
    )
      free.push(position);
  }
  // Matching reserved places take precedence over ordinary places.
  return (
    free.find((position) => {
      const requirement = requirementAt(requirements, position);
      return requirement?.role && requirementMatches(requirement, candidate);
    }) ??
    free.find((position) => {
      const requirement = requirementAt(requirements, position);
      return requirement && requirementMatches(requirement, candidate);
    }) ??
    free.find((position) => !requirementAt(requirements, position)) ??
    null
  );
}
export function unmetSlotRequirements(
  requirements: readonly SlotRequirement[],
  signups: readonly SeatOccupant[],
): SlotRequirement[] {
  return requirements.filter(
    (row) =>
      !signups.some(
        (signup) =>
          signup.status === "accepted" &&
          signup.partyIndex === row.partyIndex &&
          signup.slotIndex === row.slotIndex,
      ),
  );
}
export function recruitmentNeeds(
  requirements: readonly SlotRequirement[],
  signups: readonly SeatOccupant[],
): string {
  const counts = new Map<string, number>();
  for (const requirement of unmetSlotRequirements(requirements, signups)) {
    const label = requirementLabel(requirement);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, count]) => `${count} ${label}`).join(", ");
}
