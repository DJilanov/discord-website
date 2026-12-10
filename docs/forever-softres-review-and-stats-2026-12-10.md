# SoftRes rule review and complete imported item stats


Follow-up: [tier tokens, faction-specific Head of Onyxia, direct HR editing and attendance correction](forever-tier-tokens-and-attendance-2026-12-10.md).
Status: deployed and verified on December 10, 2026. Application commit: `a9ac6ef`.

## Rule acceptance

The SR page previously disabled item buttons when a signup needed to acknowledge
changed loot rules, but its notice only linked back to the event page. Players
arriving from Discord could therefore see loot with no direct way to unlock it.

The loot page now displays the current SR bases, duplicate rule, named hard
reserves, guild rules link and expandable raid details above the item list.
Players explicitly tick **I have read and accept these loot rules** and press
**Accept rules and choose loot**. The existing authenticated, same-origin API
validates their current policy checksum; after refreshed server state confirms
acceptance, item buttons activate on the same page. Changed rules reset consent.
An outdated-policy response keeps selection locked and provides **Reload current
rules**. No player is automatically acknowledged and no existing reserves are
cleared by this interface.
The mobile sticky Save bar stays hidden until selection is unlocked, so it cannot
overlap the acceptance button. Tooltip set headings and the first set item are
split into separate lines by the sanitized XML parser.

## Item details

All 116 unique items in the three published Forever raid catalogs now have full
imported tooltip records in `content/raid-items/forever.json`. The existing XML
importer validates item ID, Forever URL namespace, catalog name, quality, icon,
class/subclass, binding and sanitized tooltip lines. Stats, armor, damage/speed,
requirements, equip/use effects and set text come from the returned tooltip,
including actual level requirements rather than assuming every item requires 60.
The import completed at 15:49 UTC on December 10, 2026.

```sh
npx tsx scripts/raids-item-details.ts forever
# Refresh already-imported records only when a source update needs review:
npx tsx scripts/raids-item-details.ts forever --refresh
```

The source is Wowhead's public Forever XML item feed:
`https://www.wowhead.com/forever/item=ITEM_ID&xml`. The importer stops on access
errors and respects rate limits. This release adds no browser challenge bypass,
new credentials or production dependencies. XML entities/executable tooltip
markup remain rejected or removed. Local icons are reused.

Runtime enrichment now selects the details dataset by game and requires an
exact item-name match. The existing 768 TBC records retain their own dataset;
their values cannot spill into Forever. Item facts do not change catalog
checksums, raid policies, HR declarations, rosters or attendance offers. Loot-table
coverage remains partial even though every currently listed item has stats.

## Verification and release

The focused unit set checks all 116 Forever records, all 768 existing TBC records,
local icons, meaningful stats, name/edition isolation and XML sanitization.
The browser regression starts with disabled item buttons, exercises a real
stale-policy rejection, reloads the new rules, explicitly accepts them, selects
and saves loot on mobile, and opens an item dialog containing real stats.
All 57 focused unit tests, the browser regression, production Webpack build,
strict focused TypeScript and ESLint passed. The mobile rule-review and item-stat
screenshots were visually reviewed; responsive and accessibility checks passed.

No database migration or live data repair is required. Website and worker are
released together so both return enriched item views. Staging reuses the existing
Prisma/dependency installation; retain the dependency-owning previous release
while these symlinks are in use. Private import logs, source manifests, isolated
test receipts and deployment profiles are in
`.data/forever-item-stats-20261210/`.

Live verification read all 12 existing raid views and confirmed stats for all
116 unique catalog items. Website health and the sampled reserves URL returned
HTTP 200. Website and worker are online with no new errors or restarts; other
processes, raid policies, signups and saved reserves were preserved. Temporary
test PostgreSQL and its SSH tunnel are removed after the checks. No extra
attendance requests or rule changes were introduced by this follow-up.
