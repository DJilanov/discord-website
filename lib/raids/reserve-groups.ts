import { z } from "zod";

export const reserveGroupsSchema = z
  .array(
    z
      .object({
        id: z.uuid(),
        signupIds: z.array(z.string().min(1).max(100)).max(5),
      })
      .strict(),
  )
  .max(20)
  .superRefine((groups, context): void => {
    const groupsSeen = new Set<string>();
    const playersSeen = new Set<string>();
    groups.forEach((group, index): void => {
      if (groupsSeen.has(group.id))
        context.addIssue({
          code: "custom",
          path: [index, "id"],
          message: "Reserve groups must be unique.",
        });
      groupsSeen.add(group.id);
      group.signupIds.forEach((id, player): void => {
        if (playersSeen.has(id))
          context.addIssue({
            code: "custom",
            path: [index, "signupIds", player],
            message: "A player can only belong to one reserve group.",
          });
        playersSeen.add(id);
      });
    });
  });

export type ReserveGroup = z.infer<typeof reserveGroupsSchema>[number];
