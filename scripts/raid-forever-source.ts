import { load } from "cheerio";
import ts from "typescript";
import { z } from "zod";
import { normalizeCatalog, type CatalogBundle } from "../lib/raids/catalog";
import { classes, type CatalogItem } from "../lib/raids/contracts";

export const barrowLootSource = {
  url: "https://www.wowhead.com/forever/guide/raids/barrow-deeps/rewards-loot-item-levels",
  raidName: "Barrow Deeps",
  heading: "Loot by Boss in Barrow Deeps",
  bosses: [
    "Chillhowl",
    "Khalith the Dreadspinner",
    "Amethrax",
    "Ravus and Darlissa",
    "Elder Tangleclaw",
    "Well of Sorrow",
    "Del'lynar Songwood",
    "Sonya Darkhallow",
  ],
};

const itemMetadataSchema = z.object({
  name_enus: z.string().min(1).max(150),
  icon: z.string().regex(/^[a-z0-9_]{1,120}$/),
  quality: z.number().int().min(0).max(7),
});

export interface BarrowLootImport {
  bundle: CatalogBundle;
  checksum: string;
  sourceCounts: Record<string, number>;
  missingBosses: string[];
}

export function readBarrowLootGuide(
  html: string,
  capturedAt: string,
): BarrowLootImport {
  if (Buffer.byteLength(html) > 5 * 1024 * 1024)
    throw new Error("Loot guide exceeds the 5 MiB import limit.");
  const document = load(html, { scriptingEnabled: false });
  if (
    document('link[rel="canonical"]').length !== 1 ||
    document('link[rel="canonical"]').attr("href") !== barrowLootSource.url ||
    !document("h1").text().includes("Barrow Deeps Rewards Guide") ||
    !document("h1").text().includes("WoW: Forever")
  )
    throw new Error("Unexpected raid guide identity or edition.");

  // Only JSON literal metadata is read. No downloaded JavaScript is executed.
  const payloads: unknown[] = [];
  for (const element of document("script").toArray()) {
    const text = document(element).html() ?? "";
    if (!text.includes("WH.Gatherer.addData")) continue;
    const script = ts.createSourceFile(
      "loot-guide.js",
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    );
    for (const statement of script.statements) {
      if (
        !ts.isExpressionStatement(statement) ||
        !ts.isCallExpression(statement.expression)
      )
        continue;
      const call = statement.expression;
      if (
        call.expression.getText(script) !== "WH.Gatherer.addData" ||
        call.arguments.length !== 3 ||
        call.arguments[0].getText(script) !== "3" ||
        call.arguments[1].getText(script) !== "16"
      )
        continue;
      payloads.push(JSON.parse(call.arguments[2].getText(script)) as unknown);
    }
  }
  if (payloads.length !== 1)
    throw new Error("Expected one Forever item metadata table.");
  const metadata = z
    .record(z.string().regex(/^[1-9]\d*$/), z.unknown())
    .parse(payloads[0]);
  const articles = document("noscript").filter((_index, element) =>
    document(element)
      .find("h2")
      .toArray()
      .some(
        (heading) =>
          document(heading).text().trim() === barrowLootSource.heading,
      ),
  );
  if (articles.length !== 1)
    throw new Error("Expected one supported loot section.");

  const allowedSources = [...barrowLootSource.bosses, "Trash Drops"];
  const counts: Record<string, number> = Object.create(null) as Record<
    string,
    number
  >;
  const items = new Map<number, CatalogItem>();
  let inLoot = false;
  let source: string | null = null;
  let tableRead = true;
  let sections = 0;
  for (const element of articles.find("h2,h3,table").toArray()) {
    const node = document(element);
    if (element.tagName === "h2") {
      if (inLoot && !tableRead) throw new Error("Missing loot table.");
      inLoot = node.text().trim() === barrowLootSource.heading;
      if (inLoot) sections++;
      source = null;
      continue;
    }
    if (!inLoot) continue;
    if (element.tagName === "h3") {
      if (!tableRead) throw new Error("Missing loot table.");
      source = node.text().trim();
      if (!allowedSources.includes(source) || Object.hasOwn(counts, source))
        throw new Error(
          "Unknown or repeated loot source; review the new layout.",
        );
      counts[source] = 0;
      tableRead = false;
      continue;
    }
    if (!source || tableRead)
      throw new Error("Unexpected loot table placement.");
    const rows = node.find("tr").toArray();
    const headers = document(rows[0])
      .children("td,th")
      .map((_index, cell) => document(cell).text().trim())
      .get();
    if (headers.join("|") !== "Item|Type|Slot" || rows.length < 2)
      throw new Error("Unexpected loot columns or empty table.");
    for (const row of rows.slice(1)) {
      const cells = document(row).children("td,th");
      if (cells.length !== 3) throw new Error("Incomplete loot row.");
      if (cells.toArray().every((cell) => document(cell).text().trim() === "-"))
        continue;
      const links = cells.first().find("a");
      if (links.length !== 1)
        throw new Error("Expected one item link per loot row.");
      const url = new URL(links.attr("href") ?? "", barrowLootSource.url);
      const name = links.text().trim();
      const idMatch = /^\/forever\/item=([1-9]\d*)(?:\/[a-z0-9-]+)?$/.exec(
        url.pathname,
      );
      if (
        url.origin !== "https://www.wowhead.com" ||
        url.search ||
        url.hash ||
        !idMatch
      )
        throw new Error("Unexpected item URL or edition.");
      const itemId = Number(idMatch[1]);
      const facts = itemMetadataSchema.parse(metadata[String(itemId)]);
      if (facts.name_enus !== name)
        throw new Error(`Missing or conflicting item metadata: ${itemId}.`);
      const kind = source === "Trash Drops" ? "trash" : "boss";
      const existing = items.get(itemId);
      if (existing) {
        if (
          existing.kind !== kind ||
          existing.name !== name ||
          existing.lootSource.split(" / ").includes(source)
        )
          throw new Error("Conflicting or duplicate loot relationship.");
        existing.lootSource += ` / ${source}`;
      } else {
        items.set(itemId, {
          itemId,
          name,
          sourceUrl: url.href,
          lootSource: source,
          kind,
          classes: [...classes],
          evidence: "source_reported",
          icon: facts.icon,
          quality: facts.quality,
        });
      }
      counts[source]++;
    }
    tableRead = true;
  }
  if (
    sections !== 1 ||
    !tableRead ||
    allowedSources.some((entry) => !Object.hasOwn(counts, entry))
  )
    throw new Error(
      "Missing or repeated source sections; import is incomplete.",
    );
  const { bundle, checksum } = normalizeCatalog({
    schema: "forever-wowhead-loot-candidates.v1",
    game: "forever",
    raidName: barrowLootSource.raidName,
    raidSourceUrl: barrowLootSource.url,
    sourcePatch: null,
    clientBuild: null,
    availability: "confirmed",
    coverage: "partial",
    capturedAt,
    authorizedSource: true,
    items: [...items.values()],
  });
  return {
    bundle,
    checksum,
    sourceCounts: { ...counts },
    missingBosses: barrowLootSource.bosses.filter((boss) => counts[boss] === 0),
  };
}
