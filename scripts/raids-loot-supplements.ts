import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { catalogBundleSchema } from "../lib/raids/catalog";
import {
  lootSupplementsSchema,
  mergeLootSupplements,
  readLootSupplement,
} from "./raid-loot-supplements";

async function main(): Promise<void> {
  const xmlDirectory = process.argv[2];
  if (!xmlDirectory)
    throw new Error(
      "Usage: tsx scripts/raids-loot-supplements.ts reviewed-xml-directory",
    );
  const manifest = lootSupplementsSchema.parse(
    JSON.parse(
      await readFile("content/raid-catalogs/forever-supplements.json", "utf8"),
    ),
  );
  const candidates = await Promise.all(
    manifest.items.map(async (entry) => ({
      raidName: entry.raidName,
      item: readLootSupplement(
        entry,
        await readFile(
          resolve(xmlDirectory, `item-${entry.itemId}.xml`),
          "utf8",
        ),
      ),
    })),
  );
  // Validate every source before writing any catalog; never infer a raid from a token's name.
  const updates = [];
  for (const file of ["barrow-deeps", "hyjal-summit", "onyxias-lair"]) {
    const path = `content/raid-catalogs/forever/${file}.json`;
    const bundle = catalogBundleSchema.parse(
      JSON.parse(await readFile(path, "utf8")),
    );
    const items = candidates
      .filter((candidate) => candidate.raidName === bundle.raidName)
      .map((candidate) => candidate.item);
    if (items.length)
      updates.push({
        path,
        bundle: mergeLootSupplements(bundle, items, manifest.capturedAt),
      });
  }
  for (const update of updates) {
    await writeFile(update.path, JSON.stringify(update.bundle, null, 2) + "\n");
    console.log(
      JSON.stringify({
        raid: update.bundle.raidName,
        items: update.bundle.items.length,
      }),
    );
  }
}
void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "Supplement import failed.",
  );
  process.exitCode = 1;
});
