import { createHash } from "node:crypto";
import { load } from "cheerio";
import { z } from "zod";
import {
  catalogBundleSchema,
  normalizeCatalog,
  type CatalogBundle,
} from "../lib/raids/catalog";
import { classes, type CatalogItem } from "../lib/raids/contracts";
import { readRaidItemXml } from "./raid-item-source";

export const lootSupplementsSchema = z
  .object({
    schema: z.literal("forever-raid-loot-supplements.v1"),
    capturedAt: z.iso.datetime(),
    sources: z.array(z.string().url()).min(1),
    items: z
      .array(
        z
          .object({
            itemId: z.number().int().positive(),
            raidName: z.enum(["Hyjal Summit", "Onyxia's Lair", "Barrow Deeps"]),
            kind: z.enum(["quest", "token"]),
            boss: z.string().min(1).max(150),
            sourceBoss: z.string().min(1).max(150),
            sourceNpcId: z.number().int().positive(),
            sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
          })
          .strict(),
      )
      .min(1),
    unassignedTokenIds: z.array(z.number().int().positive()),
  })
  .strict()
  .refine(
    (value) =>
      new Set(value.items.map((item) => item.itemId)).size ===
      value.items.length,
    "Duplicate supplement IDs.",
  );
export type LootSupplements = z.infer<typeof lootSupplementsSchema>;

const classBits: Record<CatalogItem["classes"][number], number> = {
  Warrior: 1,
  Paladin: 2,
  Hunter: 4,
  Rogue: 8,
  Priest: 16,
  Shaman: 64,
  Mage: 128,
  Warlock: 256,
  Druid: 1024,
};
const sourceFactsSchema = z.object({
  id: z.number().int().positive(),
  reqclass: z.number().int().nonnegative().optional(),
  side: z.number().int().min(0).max(2).optional(),
  sourcemore: z.array(
    z.object({ n: z.string(), t: z.number(), ti: z.number().int() }),
  ),
});

export function readLootSupplement(
  entry: LootSupplements["items"][number],
  xml: string,
): CatalogItem {
  if (createHash("sha256").update(xml).digest("hex") !== entry.sourceSha256)
    throw new Error(
      `Source changed for ${entry.itemId}; review the source before importing.`,
    );
  const details = readRaidItemXml(xml, entry.itemId, "forever");
  const document = load(xml, { xmlMode: true });
  const facts = sourceFactsSchema.parse(
    JSON.parse(`{${document("wowhead > item > json").text()}}`),
  );
  if (
    facts.id !== entry.itemId ||
    !facts.sourcemore.some(
      (source) =>
        source.t === 1 &&
        source.ti === entry.sourceNpcId &&
        source.n === entry.sourceBoss,
    )
  )
    throw new Error(`Missing reported boss drop for ${entry.itemId}.`);
  const mask = facts.reqclass;
  if (mask !== undefined && (mask & ~Object.values(classBits).reduce((bits, value) => bits | value, 0)) !== 0)
    throw new Error(`Unknown class restriction for ${entry.itemId}.`);
  const allowed =
    mask === undefined
      ? [...classes]
      : classes.filter((name) => (mask & classBits[name]) !== 0);
  if (
    !allowed.length ||
    (entry.kind === "token" &&
      (allowed.length !== 3 ||
        !details.lines.some((line) => line.left.startsWith("Classes:"))))
  )
    throw new Error(`Unverified class restrictions for token ${entry.itemId}.`);
  return {
    itemId: entry.itemId,
    name: details.name,
    quality: details.quality,
    icon: details.icon,
    sourceUrl: `https://www.wowhead.com/forever/item=${entry.itemId}`,
    lootSource: entry.boss,
    kind: entry.kind,
    classes: allowed,
    ...(facts.side
      ? {
          faction:
            facts.side === 1 ? ("Alliance" as const) : ("Horde" as const),
        }
      : {}),
    evidence: "source_reported",
  };
}

export function mergeLootSupplements(
  bundle: CatalogBundle,
  supplements: CatalogItem[],
  capturedAt: string,
): CatalogBundle {
  if (bundle.game !== "forever")
    throw new Error("Supplement edition mismatch.");
  const items = new Map(bundle.items.map((item) => [item.itemId, item]));
  for (const item of supplements) items.set(item.itemId, item);
  return normalizeCatalog(
    catalogBundleSchema.parse({
      ...bundle,
      capturedAt,
      items: [...items.values()],
    }),
  ).bundle;
}
