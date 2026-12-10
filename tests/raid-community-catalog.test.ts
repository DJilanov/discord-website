import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import sharp from "sharp";
import { communityRaidSources, normalizeCatalog } from "../lib/raids/catalog";
import {
  communityRaidProfiles,
  readCommunityRaidLoot,
  type CommunityRaidKey,
} from "../scripts/raid-community-source";
import {
  hyjalWowheadSource,
  readHyjalNotableDrops,
} from "../scripts/raid-hyjal-source";

const capturedAt = "2026-01-01T12:00:00Z";
function communityFixture(raid: CommunityRaidKey): string {
  const profile = communityRaidProfiles[raid];
  return `<html><head><link rel="canonical" href="${communityRaidSources[profile.raidName]}"></head><body><h1>${profile.title}</h1><section id="loot">${profile.bosses.map((boss, i) => `<div class="raid-boss"><h2><span class="boss-n">${i + 1}</span>${boss}<span>no drops listed yet</span></h2>${i ? "" : '<ul><li class="item-card"><a class="item-link" href="/items/synthetic-item-900001/" style="color:var(--q4);"><img src="/icons/i/inv_test.webp"><span>Synthetic item</span></a></li></ul>'}</div>`).join("")}</section><a href="/items/unrelated-900099/">Excluded quest reward</a></body></html>`;
}
function wowheadFixture(): string {
  const markup = communityRaidProfiles.hyjal.bosses
    .map(
      (boss, i) =>
        `[box-highlight name="${boss}"][b]Notable Loot[/b]${i ? "Coming Soon" : "[item=900001]"}[/box-highlight]`,
    )
    .join("");
  return `<html><head><link rel="canonical" href="${hyjalWowheadSource}"></head><body><h1>Hyjal Summit Rewards Guide - WoW: Forever</h1><script>WH.Gatherer.addData(3, 16, {"900001":{"name_enus":"Synthetic item","quality":4,"icon":"inv_test"}}); const markup = ${JSON.stringify(markup)}; throw new Error("Do not execute imported scripts");</script></body></html>`;
}

test("Community loot imports are bounded, source-specific and always marked partial", () => {
  for (const raid of ["hyjal", "onyxia"] as const) {
    const result = readCommunityRaidLoot(
      communityFixture(raid),
      capturedAt,
      raid,
    );
    assert.equal(result.bundle.items.length, 1);
    assert.equal(result.bundle.coverage, "partial");
    assert.equal(
      result.bundle.items[0].lootSource,
      communityRaidProfiles[raid].bosses[0],
    );
    assert.equal(result.bundle.items[0].evidence, "source_reported");
    assert.equal(result.bundle.items[0].icon, "inv_test");
    assert.equal(
      result.missingBosses.length,
      communityRaidProfiles[raid].bosses.length - 1,
    );
    assert.equal(
      result.checksum,
      readCommunityRaidLoot(
        communityFixture(raid),
        "2026-02-01T12:00:00Z",
        raid,
      ).checksum,
    );
  }
});

test("Community imports reject changed identities, incomplete layouts, unsafe links and duplicates", () => {
  const html = communityFixture("hyjal");
  for (const change of [
    html.replace(
      communityRaidSources["Hyjal Summit"],
      "https://wowforeverbis.com.invalid/raids/hyjal-summit/",
    ),
    html.replace("Bandalar", "Unknown boss"),
    html.replace("Council of Thorns", "Bandalar"),
    html.replace(
      "/items/synthetic-item-900001/",
      "https://other.invalid/items/synthetic-item-900001/",
    ),
    html.replace("/icons/i/inv_test.webp", "/icons/i/../../secret.webp"),
    html.replace("color:var(--q4);", "color:var(--q99);"),
    html.replace('class="item-card"', 'class="changed-card"'),
  ])
    assert.throws(() => readCommunityRaidLoot(change, capturedAt, "hyjal"));
  assert.throws(() =>
    readCommunityRaidLoot(" ".repeat(5 * 1024 * 1024 + 1), capturedAt, "hyjal"),
  );
});

test("Hyjal supplements read literal markup without executing scripts and reject conflicting source facts", () => {
  assert.equal(readHyjalNotableDrops(wowheadFixture())[0].itemId, 900001);
  const merged = readCommunityRaidLoot(
    communityFixture("hyjal"),
    capturedAt,
    "hyjal",
    wowheadFixture(),
  );
  assert.equal(merged.bundle.items.length, 1);
  assert.deepEqual(merged.bundle.supportingSourceUrls, [hyjalWowheadSource]);
  assert.throws(() =>
    readCommunityRaidLoot(
      communityFixture("hyjal"),
      capturedAt,
      "hyjal",
      wowheadFixture().replace('"quality":4', '"quality":3'),
    ),
  );
  assert.throws(() =>
    readHyjalNotableDrops(
      wowheadFixture().replace("WoW: Forever", "The Burning Crusade"),
    ),
  );
  assert.throws(() =>
    readCommunityRaidLoot(
      communityFixture("onyxia"),
      capturedAt,
      "onyxia",
      wowheadFixture(),
    ),
  );
});

test("Reviewed Hyjal and Onyxia catalogs retain real source identities and local icons", async () => {
  for (const [file, count, raidName] of [
    ["hyjal-summit", 85, "Hyjal Summit"],
    ["onyxias-lair", 10, "Onyxia's Lair"],
  ] as const) {
    const raw: unknown = JSON.parse(
      await readFile(`content/raid-catalogs/forever/${file}.json`, "utf8"),
    );
    const { bundle } = normalizeCatalog(raw);
    assert.equal(bundle.raidName, raidName);
    assert.equal(bundle.items.length, count);
    assert.equal(bundle.coverage, "partial");
    assert(bundle.items.every((item) => item.evidence === "source_reported"));
    for (const item of bundle.items) {
      assert(item.icon);
      const icon = await sharp(
        `public/images/raids/items/forever/${item.icon}.jpg`,
      ).metadata();
      assert.equal(icon.width, 56);
      assert.equal(icon.height, 56);
    }
    assert.throws(() =>
      normalizeCatalog({ ...bundle, raidName: "Different raid" }),
    );
    assert.throws(() => normalizeCatalog({ ...bundle, coverage: "complete" }));
    assert.throws(() =>
      normalizeCatalog({
        ...bundle,
        raidSourceUrl: bundle.raidSourceUrl + "?redirect=example",
      }),
    );
  }
});
