import { z } from "zod";

export const followupRequestSchema = z
  .object({
    sourceVersion: z.number().int().positive(),
    title: z.string().trim().min(3).max(120),
    localStart: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    confirmInvites: z.literal(true),
  })
  .strict();
export type FollowupRequest = z.infer<typeof followupRequestSchema>;

export const followupViewSchema = z.object({
  available: z.boolean(),
  defaultLocalStart: z.string(),
  eligiblePlayers: z.number().int().nonnegative(),
  run: z
    .object({
      id: z.uuid(),
      eventId: z.string().nullable(),
      title: z.string(),
      localStart: z.string(),
      publication: z.enum([
        "pending",
        "publishing",
        "sent",
        "blocked",
        "uncertain",
      ]),
      recipients: z.array(
        z.object({
          id: z.uuid(),
          name: z.string(),
          state: z.enum(["pending", "signed_up", "declined"]),
          delivery: z.enum([
            "pending",
            "sending",
            "sent",
            "blocked",
            "failed",
            "uncertain",
            "skipped",
            "cancelled",
          ]),
        }),
      ),
    })
    .nullable(),
});
export type FollowupView = z.infer<typeof followupViewSchema>;
