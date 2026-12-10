import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { catalogBundleSchema } from "../lib/raids/catalog";
import {
  canReserveItem,
  itemMatchesFaction,
} from "../lib/raids/item-eligibility";
import {
  lootSupplementsSchema,
  mergeLootSupplements,
  readLootSupplement,
} from "../scripts/raid-loot-supplements";
import { raidCatalogFixture } from "./fixtures/raid-catalog";

test("Reported raid tokens retain correct boss, class group and faction-specific heads", async () => {
  const manifest = lootSupplementsSchema.parse(
    JSON.parse(
      await readFile("content/raid-catalogs/forever-supplements.json", "utf8"),
    ),
  );
  assert.equal(manifest.items.length, 14);
  for (const [file, count] of [
    ["hyjal-summit", 9],
    ["onyxias-lair", 3],
  ] as const) {
    const bundle = catalogBundleSchema.parse(
      JSON.parse(
        await readFile(`content/raid-catalogs/forever/${file}.json`, "utf8"),
      ),
    );
    const tokens = bundle.items.filter((item) => item.kind === "token");
    assert.equal(tokens.length, count);
    for (const token of tokens) {
      const expected = token.name.endsWith("Warden")
        ? ["Druid", "Hunter", "Mage"]
        : token.name.endsWith("Sentinel")
          ? ["Paladin", "Priest", "Rogue"]
          : ["Shaman", "Warlock", "Warrior"];
      assert.deepEqual([...token.classes].sort(), expected);
      const boss = token.name.includes("Helm")
        ? "Onyxia"
        : token.name.includes("Pauldrons")
          ? "Kathris the Haunted"
          : token.name.includes("Chestguard")
            ? "The Wild King"
            : "Tracker Stillwind";
      assert.equal(token.lootSource, boss);
      assert.equal(
        manifest.items.find((entry) => entry.itemId === token.itemId)?.raidName,
        bundle.raidName,
      );
      assert(!manifest.unassignedTokenIds.includes(token.itemId));
      assert(
        canReserveItem(token, {
          className: token.classes[0],
          faction: "Alliance",
        }),
      );
      assert(
        !canReserveItem(token, {
          className: token.classes.includes("Mage") ? "Warrior" : "Mage",
          faction: "Alliance",
        }),
      );
    }
    if (file === "onyxias-lair") {
      const heads = bundle.items.filter(
        (item) => item.name === "Head of Onyxia",
      );
      assert.deepEqual(
        heads.map((item) => [item.itemId, item.faction]),
        [
          [18422, "Horde"],
          [18423, "Alliance"],
        ],
      );
      assert.equal(
        heads.filter((item) => itemMatchesFaction(item, "Alliance"))[0].itemId,
        18423,
      );
      assert(
        !canReserveItem(heads[0], {
          className: "Warrior",
          faction: "Alliance",
        }),
      );
      assert(
        canReserveItem(heads[0], { className: "Warrior", faction: "Horde" }),
      );
    }
  }
});

test("Supplement importer requires reviewed XML identity, boss evidence and class restrictions", () => {
  const xml = `<wowhead><item id="1"><name>Test token</name><link>https://www.wowhead.com/forever/item=1/test-token</link><quality id="4"/><icon>inv_test</icon><class id="12"/><subclass id="0"/><json><![CDATA["id":1,"reqclass":26,"sourcemore":[{"n":"Test boss","t":1,"ti":55}]]]></json><htmlTooltip><![CDATA[<table><tr><td>Test token<br>Binds when picked up<br>Classes: Paladin, Priest, Rogue<br>Requires Level 60</td></tr></table>]]></htmlTooltip></item></wowhead>`;
  const entry = {
    itemId: 1,
    raidName: "Hyjal Summit" as const,
    kind: "token" as const,
    boss: "Test boss",
    sourceBoss: "Test boss",
    sourceNpcId: 55,
    sourceSha256: createHash("sha256").update(xml).digest("hex"),
  };
  const token = readLootSupplement(entry, xml);
  assert.deepEqual([...token.classes].sort(), ["Paladin", "Priest", "Rogue"]);
  assert.throws(() => readLootSupplement(entry, xml + " "), /Source changed/);
  assert.throws(
    () => readLootSupplement({ ...entry, sourceNpcId: 56 }, xml),
    /boss drop/,
  );
  assert.throws(
    () => readLootSupplement({ ...entry, itemId: 2 }, xml),
    /identity/,
  );
  const merged = mergeLootSupplements(
    raidCatalogFixture,
    [token],
    "2026-01-02T00:00:00Z",
  );
  assert.equal(merged.items.length, 4);
  assert.deepEqual(
    mergeLootSupplements(merged, [token], merged.capturedAt),
    merged,
  );
});
