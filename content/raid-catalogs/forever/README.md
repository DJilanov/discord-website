# Forever raid loot

Current partial releases include Barrow Deeps (21 items), Hyjal Summit (85) and
Onyxia's Lair (10). Hyjal combines the reviewed Forever BiS boss tables with
additional Wowhead notable drops. Onyxia uses the community table instead of
importing every entry from Wowhead's explicitly cautioned Classic-contaminated
table. [Research, provenance and refresh commands](../../../docs/forever-raid-softres-2026-12-10.md)
describe each source and known gaps. Community relationships have their own
source schema and cannot claim client verification or complete coverage.

All 116 listed items now have separately imported Forever tooltip/stat records;
see [item stats and rule-review update](../../../docs/forever-softres-review-and-stats-2026-12-10.md).
Partial coverage describes undiscovered drops, not missing stats for listed items.

`barrow-deeps.json` is a source-reported, partial Barrow Deeps catalog containing
21 unique items: 18 boss drops across five encounters and three trash drops.
It comes from the explicit boss/trash tables in
[Wowhead's rewards guide](https://www.wowhead.com/forever/guide/raids/barrow-deeps/rewards-loot-item-levels),
captured December 10, 2026 at 13:38 UTC. The saved source SHA-256 is
`bcb3e404716e6fbe8fa9cc591587bde303fe592da82735c0351c8336e1ba491d`.

Ravus and Darlissa, Del'lynar Songwood, and Sonya Darkhallow had no listed drops
in that capture. Key fragments, quest results, crafted items and unrelated tier
or vendor tables are excluded. Additional community-only reports are not part
of this release. No item-level, drop-rate or complete-table claim is inferred.

Names, IDs, icons, quality and loot relationships come from the same guide.
The guide does not establish explicit class restrictions; these lists therefore
permit all classes. Equipment proficiency, spec relevance and raid-leader loot
rules still apply. Full tooltip statistics and binding/category metadata are
not asserted. The corresponding 56-pixel icons are stored locally under
`public/images/raids/items/forever/`, from Wowhead's icon CDN; retain attribution.

Generate a new candidate from an authorized saved page without executing page
scripts or making network requests:

```sh
npx tsx scripts/raids-barrow-catalog.ts \
  --html /path/to/saved-guide.html \
  --captured-at ACTUAL_ISO_CAPTURE_TIME \
  --output content/raid-catalogs/forever/barrow-deeps.json \
  --report artifacts/barrow-loot-review.json
npm run raids:loot:import -- content/raid-catalogs/forever/barrow-deeps.json
```

The second command is a dry run. The parser stops on identity, edition, table,
metadata or encounter changes and always marks coverage partial. A missing boss
or newly added section needs review. Reimporting an unchanged catalog is
idempotent. Publication uses the existing owner/admin stage-and-review workflow;
existing raids retain their catalog until an explicit settings edit selects a
new release.
