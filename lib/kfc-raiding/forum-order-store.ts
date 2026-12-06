import path from "node:path";
import { randomUUID } from "node:crypto";
import { open, rename } from "node:fs/promises";
import { z } from "zod";
import { discordId } from "../discord-audit";
import { RaidingStore } from "./storage";

const anchorSchema = z.object({
  id: discordId,
  nonce: z.string(),
  content: z.string(),
});
export const forumOrderStateSchema = z.object({
  lastRepairAt: z.number().default(0),
  notes: z
    .record(
      discordId,
      z.object({
        phase: z.enum(["creating", "sent", "held"]),
        nonce: z.string(),
        content: z.string(),
        startsAt: z.string().datetime().optional(),
        id: discordId.optional(),
        previous: anchorSchema.optional(),
      }),
    )
    .default({}),
});
export type ForumOrderState = z.infer<typeof forumOrderStateSchema>;

export class ForumOrderStore {
  readonly guard: RaidingStore;
  constructor(
    readonly root = path.join(process.cwd(), ".data/raid-forum-maintenance"),
  ) {
    this.guard = new RaidingStore(root);
  }
  async read(): Promise<ForumOrderState> {
    try {
      return forumOrderStateSchema.parse(await this.guard.read("state"));
    } catch (error: unknown) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        return forumOrderStateSchema.parse({});
      throw error;
    }
  }
  async save(state: ForumOrderState): Promise<void> {
    const temporary = path.join(this.root, `state-${randomUUID()}.tmp`);
    const handle = await open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(
        JSON.stringify(forumOrderStateSchema.parse(state)),
      );
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, path.join(this.root, "state.json"));
  }
}
