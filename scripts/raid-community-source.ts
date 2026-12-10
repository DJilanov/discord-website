import { load } from "cheerio";
import {
  communityRaidSources,
  normalizeCatalog,
  type CatalogBundle,
} from "../lib/raids/catalog";
import { classes, type CatalogItem } from "../lib/raids/contracts";
import { hyjalWowheadSource, readHyjalNotableDrops } from "./raid-hyjal-source";

export const communityRaidProfiles = {
  hyjal: {
    raidName: "Hyjal Summit",
    title: "WoW Forever Hyjal Summit Loot Table",
    bosses: [
      "Bandalar",
      "Ancient of Decay",
      "Time-Lost Battalion",
      "Sylvestris Dusksong",
      "Old Gloomlurker",
      "Gharalis the Abyssal",
      "Kathris the Haunted",
      "Anara Chillwind",
      "Elder Minderel",
      "Tracker Stillwind",
      "Council of Thorns",
      "Nythus the Dreambound",
      "The Wild King",
    ],
  },
  onyxia: {
    raidName: "Onyxia's Lair",
    title: "WoW Forever Onyxia Loot Table",
    bosses: ["Onyxia"],
  },
} as const;
export type CommunityRaidKey = keyof typeof communityRaidProfiles;
export interface CommunityLootImport {
  bundle: CatalogBundle;
  checksum: string;
  sourceCounts: Record<string, number>;
  missingBosses: string[];
}

export function readCommunityRaidLoot(
  html: string,
  capturedAt: string,
  raid: CommunityRaidKey,
  wowheadHtml?: string,
): CommunityLootImport {
  if (Buffer.byteLength(html) > 5 * 1024 * 1024)
    throw new Error("Loot source exceeds the 5 MiB limit.");
  const profile = communityRaidProfiles[raid];
  const sourceUrl = communityRaidSources[profile.raidName];
  const $ = load(html, { scriptingEnabled: false });
  if (
    $('link[rel="canonical"]').length !== 1 ||
    $('link[rel="canonical"]').attr("href") !== sourceUrl ||
    $("h1").length !== 1 ||
    $("h1").text().trim() !== profile.title ||
    $("#loot").length !== 1
  )
    throw new Error("Unexpected community raid source identity or edition.");
  const items = new Map<number, CatalogItem>();
  const sourceCounts: Record<string, number> = {};
  for (const section of $("#loot .raid-boss").toArray()) {
    const node = $(section);
    const heading = node.children("h2");
    const boss = heading.clone().find("span").remove().end().text().trim();
    if (
      heading.length !== 1 ||
      !(profile.bosses as readonly string[]).includes(boss) ||
      Object.hasOwn(sourceCounts, boss)
    )
      throw new Error(
        "Unknown or repeated raid boss; review the new source layout.",
      );
    sourceCounts[boss] = 0;
    for (const card of node.find(".item-card").toArray()) {
      const link = $(card).children("a.item-link");
      const href = link.attr("href") ?? "";
      const idMatch = /^\/items\/[a-z0-9-]+-([1-9]\d*)\/$/.exec(href);
      const name = link.children("span").text().trim();
      const image = link.children("img");
      const imageUrl = new URL(image.attr("src") ?? "", sourceUrl);
      const iconMatch =
        imageUrl.origin === "https://wowforeverbis.com"
          ? /^\/icons\/i\/([a-z0-9_]{1,120})\.webp$/.exec(imageUrl.pathname)
          : imageUrl.origin === "https://wow.zamimg.com"
            ? /^\/images\/wow\/icons\/medium\/([a-z0-9_]{1,120})\.jpg$/.exec(
                imageUrl.pathname,
              )
            : null;
      const quality = /^color:var\(--q([0-7])\);$/.exec(
        link.attr("style") ?? "",
      );
      if (
        link.length !== 1 ||
        link.children("span").length !== 1 ||
        image.length !== 1 ||
        !idMatch ||
        !name ||
        !iconMatch ||
        !quality ||
        imageUrl.search ||
        imageUrl.hash ||
        imageUrl.username ||
        imageUrl.password
      )
        throw new Error("Incomplete item or unsafe item/icon identity.");
      const itemId = Number(idMatch[1]);
      const candidate: CatalogItem = {
        itemId,
        name,
        icon: iconMatch[1],
        quality: Number(quality[1]),
        sourceUrl: `https://www.wowhead.com/forever/item=${itemId}`,
        lootSource: boss,
        kind: "boss",
        classes: [...classes],
        evidence: "source_reported",
      };
      const previous = items.get(itemId);
      if (previous) {
        if (
          previous.name !== name ||
          previous.icon !== candidate.icon ||
          previous.quality !== candidate.quality ||
          previous.lootSource.split(" / ").includes(boss)
        )
          throw new Error("Conflicting or duplicate loot relationship.");
        previous.lootSource += ` / ${boss}`;
      } else items.set(itemId, candidate);
      sourceCounts[boss]++;
    }
    if (node.find("a.item-link").length !== sourceCounts[boss])
      throw new Error("Unexpected loot row layout.");
  }
  if (profile.bosses.some((boss) => !Object.hasOwn(sourceCounts, boss)))
    throw new Error("Missing boss sections; review the new source layout.");
  if (wowheadHtml !== undefined) {
    if (raid !== "hyjal")
      throw new Error(
        "Only the reviewed Hyjal guide may supplement this import.",
      );
    for (const item of readHyjalNotableDrops(wowheadHtml)) {
      const existing = items.get(item.itemId);
      if (existing) {
        if (
          existing.name !== item.name ||
          existing.quality !== item.quality ||
          existing.icon !== item.icon ||
          !existing.lootSource.split(" / ").includes(item.lootSource)
        )
          throw new Error(
            `Conflicting community/Wowhead facts for item ${item.itemId}.`,
          );
      } else {
        items.set(item.itemId, item);
        sourceCounts[item.lootSource]++;
      }
    }
  }
  const { bundle, checksum } = normalizeCatalog({
    schema: "forever-community-loot-candidates.v1",
    game: "forever",
    raidName: profile.raidName,
    raidSourceUrl: sourceUrl,
    sourcePatch: null,
    clientBuild: null,
    availability: "confirmed",
    coverage: "partial",
    capturedAt,
    ...(wowheadHtml !== undefined
      ? { supportingSourceUrls: [hyjalWowheadSource] }
      : {}),
    authorizedSource: true,
    items: [...items.values()],
  });
  return {
    bundle,
    checksum,
    sourceCounts,
    missingBosses: profile.bosses.filter((boss) => sourceCounts[boss] === 0),
  };
}
