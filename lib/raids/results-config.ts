import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { kfcGuildId, kfcApplicationId } from "@/content/kfc-community";

const configSchema = z
  .object({
    guildId: z.literal(kfcGuildId),
    applicationId: z.literal(kfcApplicationId),
    sourceForumId: z.literal("1565932273944231957"),
    forumId: z.string().regex(/^\d{17,20}$/),
    summaryThreadId: z.string().regex(/^\d{17,20}$/),
  })
  .strict();
export type RaidResultsConfig = z.infer<typeof configSchema>;
export async function raidResultsConfig(): Promise<RaidResultsConfig | null> {
  try {
    return configSchema.parse(
      JSON.parse(
        await readFile(
          path.join(process.cwd(), ".data/raid-results/config.json"),
          "utf8",
        ),
      ),
    );
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return null;
    throw error;
  }
}
