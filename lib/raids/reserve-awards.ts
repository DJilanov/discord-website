import { z } from "zod";

export const MAX_SAVED_RESERVES = 25;
export const defaultRoleReserves = {
  tank: 3,
  healer: 3,
  damage: 2,
  lead: 3,
} as const;
export const reserveAwardValuesSchema = z
  .object({
    consumables: z.boolean(),
    lead: z.boolean(),
    bonus: z.number().int().min(0).max(10),
    note: z.string().trim().max(300),
  })
  .strict();
export const reserveAwardsSchema = reserveAwardValuesSchema.refine(
  (value) => value.bonus === 0 || value.note.length >= 3,
  {
    path: ["note"],
    message: "Give a short reason for an extra SR bonus.",
  },
);
export type ReserveAwards = z.infer<typeof reserveAwardsSchema>;
export const noReserveAwards: ReserveAwards = {
  consumables: false,
  lead: false,
  bonus: 0,
  note: "",
};
