import { z } from "zod";

export const resultOutcomes = ["full_clear", "partial", "cancelled"] as const;
export const resultLabels = {
  full_clear: "Full clear",
  partial: "Partial progress",
  cancelled: "Cancelled",
} as const;
export const resultFieldsSchema = z
  .object({
    outcome: z.enum(resultOutcomes),
    completedAt: z.string().datetime({ offset: true }),
    finalBoss: z.string().trim().max(100),
    recap: z.string().trim().max(1000),
    logsUrl: z.union([
      z.literal(""),
      z
        .url()
        .max(1000)
        .refine((value) => {
          const url = new URL(value);
          return url.protocol === "https:" && !url.username && !url.password;
        }, "Use an HTTPS logs link without credentials."),
    ]),
  })
  .strict();
export const resultDraftSchema = resultFieldsSchema.extend({
  image: z
    .object({
      key: z.string().regex(/^[a-z0-9-]+\.webp$/),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
      size: z.number().int().positive(),
    })
    .nullable(),
});
export type ResultDraft = z.infer<typeof resultDraftSchema>;
export const resultSnapshotSchema = resultDraftSchema.extend({
  event: z.object({
    title: z.string(),
    raidName: z.string(),
    game: z.enum(["forever", "tbc"]),
    leader: z.string(),
    assistant: z.string(),
    capacity: z.number().int().positive(),
    startsAt: z.string().datetime(),
    discordUrl: z.url(),
  }),
});
export type ResultSnapshot = z.infer<typeof resultSnapshotSchema>;
export function hasConfirmedRaidClear(raw: unknown): boolean {
  const parsed = resultSnapshotSchema.safeParse(raw);
  return (
    parsed.success &&
    parsed.data.outcome === "full_clear" &&
    Boolean(parsed.data.image && parsed.data.finalBoss)
  );
}
export const saveResultSchema = resultFieldsSchema
  .extend({
    eventVersion: z.number().int().positive(),
    resultVersion: z.number().int().nonnegative(),
    removeScreenshot: z.boolean().default(false),
  })
  .strict();
export const publishResultSchema = z
  .object({
    eventVersion: z.number().int().positive(),
    resultVersion: z.number().int().positive(),
    requestKey: z.uuid(),
    confirm: z.literal(true),
  })
  .strict();
export const resultViewSchema = z.object({
  version: z.number().int(),
  eventVersion: z.number().int(),
  draft: resultFieldsSchema.extend({ hasScreenshot: z.boolean() }).nullable(),
  published: resultFieldsSchema
    .extend({ hasScreenshot: z.boolean() })
    .nullable(),
  status: z.enum([
    "draft",
    "pending",
    "delivering",
    "uncertain",
    "sent",
    "blocked",
  ]),
  publishedVersion: z.number().int(),
  deliveredVersion: z.number().int(),
  discordUrl: z.string().nullable(),
  archiveDone: z.boolean(),
  configured: z.boolean(),
});
export type ResultView = z.infer<typeof resultViewSchema>;
