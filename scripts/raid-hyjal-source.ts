import { load } from "cheerio";
import ts from "typescript";
import { z } from "zod";
import { classes, type CatalogItem } from "../lib/raids/contracts";

export const hyjalWowheadSource =
  "https://www.wowhead.com/forever/guide/raids/hyjal-summit/rewards-loot-item-levels";
const bosses = [
  "Bandalar",
  "Time-Lost Battalion",
  "Old Gloomlurker",
  "Kathris the Haunted",
  "Elder Minderel",
  "Council of Thorns",
  "The Wild King",
  "Ancient of Decay",
  "Sylvestris Dusksong",
  "Gharalis the Abyssal",
  "Anara Chillwind",
  "Tracker Stillwind",
  "Nythus the Dreambound",
];
const factsSchema = z.object({
  name_enus: z.string().min(1).max(150),
  quality: z.number().int().min(0).max(7),
  icon: z.string().regex(/^[a-z0-9_]{1,120}$/),
});

export function readHyjalNotableDrops(html: string): CatalogItem[] {
  if (Buffer.byteLength(html) > 5 * 1024 * 1024)
    throw new Error("Loot guide exceeds the 5 MiB limit.");
  const $ = load(html, { scriptingEnabled: false });
  if (
    $('link[rel="canonical"]').length !== 1 ||
    $('link[rel="canonical"]').attr("href") !== hyjalWowheadSource ||
    !$("h1").text().includes("Hyjal Summit Rewards Guide") ||
    !$("h1").text().includes("WoW: Forever")
  )
    throw new Error("Unexpected Hyjal source identity or edition.");
  const metadata: unknown[] = [];
  const markups = new Set<string>();
  for (const element of $("script").toArray()) {
    const text = $(element).html() ?? "";
    if (
      !text.includes("WH.Gatherer.addData") &&
      !text.includes("box-highlight")
    )
      continue;
    const script = ts.createSourceFile(
      "source.js",
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.JS,
    );
    function visit(node: ts.Node): void {
      if (
        ts.isCallExpression(node) &&
        node.expression.getText(script) === "WH.Gatherer.addData" &&
        node.arguments.length === 3 &&
        node.arguments[0].getText(script) === "3" &&
        node.arguments[1].getText(script) === "16"
      )
        metadata.push(JSON.parse(node.arguments[2].getText(script)) as unknown);
      if (
        ts.isStringLiteral(node) &&
        node.text.includes('[box-highlight name="Bandalar"')
      )
        markups.add(node.text);
      ts.forEachChild(node, visit);
    }
    visit(script);
  }
  if (metadata.length !== 1 || markups.size !== 1)
    throw new Error(
      "Expected one Hyjal item table and one notable-loot markup.",
    );
  const facts = z
    .record(z.string().regex(/^[1-9]\d*$/), z.unknown())
    .parse(metadata[0]);
  const markup = [...markups][0];
  const blocks = [
    ...markup.matchAll(
      /\[box-highlight name="([^"]+)"[^\]]*\]([\s\S]*?)\[\/box-highlight\]/g,
    ),
  ].filter((block) => bosses.includes(block[1]));
  if (
    blocks.length !== bosses.length ||
    new Set(blocks.map((block) => block[1])).size !== bosses.length
  )
    throw new Error("Missing or repeated Hyjal bosses in notable-loot markup.");
  const items: CatalogItem[] = [];
  for (const [, boss, body] of blocks) {
    const loot = body.split("[b]Notable Loot[/b]")[1];
    if (loot === undefined) throw new Error("Missing notable-loot section.");
    for (const match of loot.matchAll(/\[item=([1-9]\d*)\]/g)) {
      const itemId = Number(match[1]);
      const item = factsSchema.parse(facts[String(itemId)]);
      items.push({
        itemId,
        name: item.name_enus,
        icon: item.icon,
        quality: item.quality,
        sourceUrl: `https://www.wowhead.com/forever/item=${itemId}`,
        lootSource: boss,
        kind: "boss",
        classes: [...classes],
        evidence: "source_reported",
      });
    }
  }
  return items;
}
