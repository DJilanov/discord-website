import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { CatalogCoverage } from "../components/raids/catalog-coverage";
import { RaidItemIcon } from "../components/raids/item-inspection";
import { isGameWowheadUrl, normalizeCatalog } from "../lib/raids/catalog";
import type { CatalogView } from "../lib/raids/contracts";
import {
  barrowLootSource,
  readBarrowLootGuide,
} from "../scripts/raid-forever-source";
import { raidCatalogFixture } from "./fixtures/raid-catalog";

const capturedAt = "2026-01-01T12:00:00Z";
function guide(): string {
  const metadata = {
    900001: { name_enus: "Synthetic boss item", icon: "test_boss", quality: 4 },
    900002: {
      name_enus: "Synthetic trash item",
      icon: "test_trash",
      quality: 4,
    },
    900003: { unrelated: "Not part of the loot table" },
  };
  const table = (item: string): string =>
    `<table><tr><td>Item</td><td>Type</td><td>Slot</td></tr>${item}</table>`;
  const row = (id: number, name: string): string =>
    `<tr><td><a href="/forever/item=${id}">${name}</a></td><td>Cloth</td><td>Wrist</td></tr>`;
  return `<html><head><link rel="canonical" href="${barrowLootSource.url}"></head><body>
    <h1>Barrow Deeps Rewards Guide - Loot &amp; Item Levels - WoW: Forever</h1>
    <script>WH.Gatherer.addData(3, 16, ${JSON.stringify(metadata)}); throw new Error("Never execute imported scripts");</script>
    <noscript><h2>Quest and key rewards</h2>${table(row(900003, "Excluded quest item"))}
    <h2>${barrowLootSource.heading}</h2>
    ${barrowLootSource.bosses.map((boss, index) => `<h3>${boss}</h3>${table(index === 0 ? row(900001, "Synthetic boss item") : "<tr><td>-</td><td>-</td><td>-</td></tr>")}`).join("")}
    <h3>Trash Drops</h3>${table(row(900002, "Synthetic trash item"))}
    <h2>Other content</h2>${table(row(900003, "Excluded unrelated link"))}</noscript></body></html>`;
}

test("Nested Wowhead guides retain edition and URL safety restrictions", () => {
  assert(isGameWowheadUrl(barrowLootSource.url, "forever", "guide"));
  assert(
    isGameWowheadUrl(
      "https://www.wowhead.com/tbc/guide/raids/example/loot",
      "tbc",
      "guide",
    ),
  );
  for (const url of [
    barrowLootSource.url.replace("/forever/", "/tbc/"),
    barrowLootSource.url + "?redirect=example",
    barrowLootSource.url + "#loot",
    barrowLootSource.url.replace("www.wowhead.com", "www.wowhead.com.invalid"),
    barrowLootSource.url.replace("https://", "http://"),
    barrowLootSource.url.replace("https://", "https://user@"),
    barrowLootSource.url.replace("/raids/", "/raids/../"),
    barrowLootSource.url.replace("/raids/", "/raids/%2e%2e/"),
    barrowLootSource.url.replace("/raids/", "/raids//"),
    barrowLootSource.url.replace("/raids/", "/raids\\"),
  ])
    assert.equal(isGameWowheadUrl(url, "forever", "guide"), false, url);
});

test("Offline guide import scopes drops, preserves empty bosses and never executes source scripts", () => {
  const result = readBarrowLootGuide(guide(), capturedAt);
  assert.deepEqual(
    result.bundle.items.map((item) => item.itemId),
    [900001, 900002],
  );
  assert.equal(result.bundle.items[0].lootSource, "Chillhowl");
  assert.equal(result.bundle.items[1].kind, "trash");
  assert.equal(result.bundle.items[0].icon, "test_boss");
  assert.equal(result.bundle.coverage, "partial");
  assert.equal(result.bundle.clientBuild, null);
  assert.deepEqual(result.missingBosses, barrowLootSource.bosses.slice(1));
  assert.equal(
    result.checksum,
    readBarrowLootGuide(guide(), "2026-02-01T12:00:00Z").checksum,
  );
});

test("Changed source identity, missing sections, unsafe links and conflicting facts fail closed", () => {
  for (const html of [
    guide().replace(
      barrowLootSource.url,
      barrowLootSource.url.replace("forever", "tbc"),
    ),
    guide().replace("<h3>Chillhowl</h3>", "<h3>Unreviewed Boss</h3>"),
    guide().replace("<h3>Trash Drops</h3>", "<h3>Chillhowl</h3>"),
    guide().replace(
      'href="/forever/item=900001"',
      'href="https://other.invalid/forever/item=900001"',
    ),
    guide().replace('href="/forever/item=900001"', 'href="/tbc/item=900001"'),
    guide().replace(
      '"name_enus":"Synthetic boss item"',
      '"name_enus":"Conflicting item"',
    ),
    guide().replaceAll("<td>Type</td>", "<td>Unexpected column</td>"),
    guide().replace(
      /WH\.Gatherer\.addData\(3, 16, .*?\);/,
      "WH.Gatherer.addData(3, 16, fetchSecret());",
    ),
    guide().replace("<h3>Sonya Darkhallow</h3>", ""),
  ])
    assert.throws(() => readBarrowLootGuide(html, capturedAt));
  assert.throws(() =>
    readBarrowLootGuide(" ".repeat(5 * 1024 * 1024 + 1), capturedAt),
  );
});

test("Reviewed Barrow bundle has 21 unique sourced drops and real local icons", async () => {
  const { bundle } = normalizeCatalog(
    JSON.parse(
      await readFile("content/raid-catalogs/forever/barrow-deeps.json", "utf8"),
    ),
  );
  assert.equal(bundle.raidName, "Barrow Deeps");
  assert.equal(bundle.game, "forever");
  assert.equal(bundle.coverage, "partial");
  assert.equal(bundle.items.length, 21);
  assert.equal(new Set(bundle.items.map((item) => item.itemId)).size, 21);
  assert.equal(bundle.items.filter((item) => item.kind === "trash").length, 3);
  assert(bundle.items.every((item) => item.evidence === "source_reported"));
  assert(
    !bundle.items.some((item) =>
      [277136, 277172, 277174, 277179].includes(item.itemId),
    ),
  );
  for (const item of bundle.items) {
    assert(item.icon);
    assert.equal(item.quality, 4);
    const image = await sharp(
      `public/images/raids/items/forever/${item.icon}.jpg`,
    ).metadata();
    assert.equal(image.format, "jpeg");
    assert.equal(image.width, 56);
    assert.equal(image.height, 56);
  }
});

test("Icon-only item facts render without fabricated tooltip metadata and reject unsafe asset names", () => {
  const item = {
    ...raidCatalogFixture.items[0],
    icon: "inv_test_icon",
    quality: 4,
  };
  const html = renderToStaticMarkup(
    createElement(RaidItemIcon, { item, game: "forever" }),
  );
  assert.match(html, /\/images\/raids\/items\/forever\/inv_test_icon\.jpg/);
  assert.match(html, /raid-quality-4/);
  for (const change of [
    { icon: "../../secret" },
    { icon: "https://other.invalid/icon" },
    { quality: 8 },
  ])
    assert.throws(() =>
      normalizeCatalog({
        ...raidCatalogFixture,
        items: [{ ...item, ...change }],
      }),
    );
});

test("Partial coverage is explained to players and absent or complete catalogs stay quiet", () => {
  const catalog: CatalogView = {
    id: "synthetic",
    game: "forever",
    raidName: "Test",
    checksum: "test",
    sourcePatch: null,
    clientBuild: null,
    items: raidCatalogFixture.items,
    coverage: "partial",
  };
  const html = renderToStaticMarkup(
    createElement(CatalogCoverage, { catalog }),
  );
  assert.match(html, /3 items/);
  assert.match(html, /loot list is incomplete/);
  for (const value of [
    null,
    { ...catalog, coverage: "complete" as const },
    { ...catalog, coverage: undefined },
  ])
    assert.equal(
      renderToStaticMarkup(createElement(CatalogCoverage, { catalog: value })),
      "",
    );
});
