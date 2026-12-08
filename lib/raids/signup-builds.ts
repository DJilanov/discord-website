import { z } from "zod";
import {
  specializationMatchesClass,
  specializationNames,
  type ClassName,
} from "./specializations";

export const combatBuildSchema = z
  .object({
    specialization: z.enum(specializationNames),
    role: z.enum(["tank", "healer", "damage"]),
  })
  .strict();
export type CombatBuild = z.infer<typeof combatBuildSchema>;

export function buildKey(build: CombatBuild): string {
  return `${build.specialization}:${build.role}`;
}

export function buildLabel(build: CombatBuild): string {
  return `${build.specialization} · ${build.role === "damage" ? "DPS" : build.role === "healer" ? "Healer" : "Tank"}`;
}

export const buildOptionsSchema = z
  .object({
    preferred: combatBuildSchema,
    alternatives: z.array(combatBuildSchema).max(8),
  })
  .strict()
  .superRefine((options, context): void => {
    const keys = [options.preferred, ...options.alternatives].map(buildKey);
    if (new Set(keys).size !== keys.length)
      context.addIssue({
        code: "custom",
        path: ["alternatives"],
        message:
          "Choose each spec and role once; your main spec is already included.",
      });
  });
export type BuildOptions = z.infer<typeof buildOptionsSchema>;

export const lootOverrideSchema = combatBuildSchema
  .extend({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();
export type LootOverride = z.infer<typeof lootOverrideSchema>;

interface BuildSignup {
  character: { specialization: string | null };
  role: string;
  buildOptions?: unknown;
  lootOverride?: unknown;
}

export function assignedBuild(signup: BuildSignup): CombatBuild | null {
  const result = combatBuildSchema.safeParse({
    specialization: signup.character.specialization,
    role: signup.role,
  });
  return result.success ? result.data : null;
}

export function offeredBuilds(signup: BuildSignup): CombatBuild[] {
  if (signup.buildOptions != null) {
    const options = buildOptionsSchema.parse(signup.buildOptions);
    return [options.preferred, ...options.alternatives];
  }
  const current = assignedBuild(signup);
  return current ? [current] : [];
}

export function preferredBuild(signup: BuildSignup): CombatBuild | null {
  return offeredBuilds(signup)[0] ?? null;
}

export function lootBuild(signup: BuildSignup): CombatBuild | null {
  if (signup.lootOverride == null) return assignedBuild(signup);
  const override = lootOverrideSchema.parse(signup.lootOverride);
  return { specialization: override.specialization, role: override.role };
}

export function lootRole(
  signup: BuildSignup | undefined,
): "tank" | "healer" | "damage" | "participant" {
  return signup ? (lootBuild(signup)?.role ?? "participant") : "participant";
}

export function optionsMatchClass(
  options: BuildOptions,
  className: ClassName,
): boolean {
  return [options.preferred, ...options.alternatives].every((build) =>
    specializationMatchesClass(className, build.specialization),
  );
}

export function buildFromKey(key: string): CombatBuild {
  const [specialization, role, ...rest] = key.split(":");
  if (rest.length) throw new Error("Invalid spec and role choice.");
  return combatBuildSchema.parse({ specialization, role });
}

export function buildMetadata(
  signup: BuildSignup,
):
  | {
      preferredBuild: CombatBuild;
      lootSpec: CombatBuild;
      lootException?: string;
    }
  | Record<string, never> {
  const preferred = preferredBuild(signup),
    loot = lootBuild(signup);
  if (
    ((signup.buildOptions == null || buildOptionsSchema.parse(signup.buildOptions).alternatives.length === 0) && signup.lootOverride == null) ||
    !preferred ||
    !loot
  )
    return {};
  return {
    preferredBuild: preferred,
    lootSpec: { specialization: loot.specialization, role: loot.role },
    ...(signup.lootOverride != null
      ? { lootException: lootOverrideSchema.parse(signup.lootOverride).reason }
      : {}),
  };
}
