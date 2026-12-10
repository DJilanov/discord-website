# Forever tier tokens, Head of Onyxia and attendance correction

Status: committed, pushed and deployed on December 10, 2026. Application commit `966f6ed`.

## Loot and organizer controls

The equipment-only imports omitted quest drops and tier tokens. The supplement
manifest `content/raid-catalogs/forever-supplements.json` records reviewed XML
hashes and source boss/NPC identities. The importer validates edition, item ID,
reported boss, class mask, faction and sanitized tooltip before merging. Existing
published catalog bundles remain immutable; live raids receive new versions.

| Raid | Catalog | Added drops |
| --- | ---: | --- |
| Hyjal Summit | 94 | Nine tokens: three chestguards from The Wild King, three pauldrons from Kathris the Haunted, three boots from Tracker Stillwind. |
| Onyxia's Lair | 15 total; 14 per faction | Three helm tokens and the faction-appropriate Head of Onyxia (18423 Alliance; 18422 Horde). |
| Barrow Deeps | 21 | No invented tier placements; six glove/legging token IDs still lack reported bosses. |

Harbinger is Warrior/Shaman/Warlock; Sentinel is Paladin/Priest/Rogue; Warden is
Hunter/Mage/Druid. Restrictions apply in both website and native Discord saving.
All 130 unique listed items have edition-matched tooltips and local icons.
Quest items and tokens correctly have requirements, rather than fabricated stats.
Coverage remains partial and source-reported.

Sources: [Wowhead token report](https://www.wowhead.com/forever/news/tier-token-groupings-in-wow-forever-384171)
and each item's public Forever XML record (`/forever/item=ID&xml`). The XML now
also reports chestguards from The Wild King; the article's older chest row is
still unknown. Glove/legging sources are not inferred from other editions.

After refreshing the base community catalogs, reapply the supplement before
review/staging. Use the reviewed saved XML files, not a fresh mutable response
with an old hash. Changed sources require a new review and manifest hash:

```sh
npx tsx scripts/raids-loot-supplements.ts /path/to/reviewed-xml-directory
npx tsx scripts/raids-item-details.ts forever
npm run raids:loot:import -- content/raid-catalogs/forever/hyjal-summit.json
npm run raids:loot:import -- content/raid-catalogs/forever/onyxias-lair.json
```

Organizers now have **Manage hard reserves** directly on the reserves page. It
supports search, explicit item selection and existing category selectors. The
narrow API checks organizer access, current event version, open/deadline state,
faction and catalog membership. Existing player SRs are never silently removed:
an attempted conflicting HR is rejected. Unsaved personal SR edits must be saved
or discarded first. No Head or token is automatically declared HR by this release.

## Attendance incident

The decline in Psy's December 10 run was not the reset trigger. The 15:24 UTC
SoftRes enable operation changed the shared policy checksum, which renewed nine
attendance offers at 15:24:45. A decline at 13:56 preceded that separate operation.

Attendance comparison now validates the stored offer/hash and compares attendance
terms independently of catalog/HR/SR-only changes. Existing hashes remain readable.
Character, assigned role/spec/MS exception, date/duration, organizer/server and
written preparation changes still invalidate the offer. Party moves, other
players' declines and loot-only edits preserve the recorded response/version.
Refreshing an invitation does not silently acknowledge new loot rules. The SR
page still requires explicit current-policy review; stale-policy validation stays.

Recovery uses actual append-only response records and the pre-rollout publication.
It restores only pending/expired invitations where the latest recorded answer was
confirmed/manual on the preceding version and attendance terms remain identical.
Newer replies and declines are preserved; no player reply is fabricated. Backups
and owner-attributed audits identify the original response used. Matching cards
and existing DMs are updated through the normal delivery queue.

## Verification and release

Focused unit/schema/source tests, strict TypeScript and ESLint passed. The native
PostgreSQL suite passes 49 checks, including independent decline/loot-edit coverage,
HR conflicts, wrong-faction heads, restricted tokens, deadlines and authorization.
Both desktop/mobile Playwright flows passed, exercising Head selection, organizer
HR edits, class-disabled tokens, explicit loot-rule acceptance, saved-SR protection
and non-organizer access. The focused set passed 39 tests; canonical PostgreSQL
passed another 15 checks. Accessibility checks and the full production Webpack
build passed. Private receipts and source captures live under
`.data/forever-quest-tokens-20261210/`.

Deploy web and raid worker together, reusing existing dependency copies. Upgrade
only the six open, future, confirmed Hyjal/Onyxia raids; preserve all existing
settings, signups and saved choices. Verify live cards before restoring previously
approved website visibility with an owner audit. Preserve other PM2 processes.

Production verification confirmed both services online with zero restarts/new
error-log output, healthy HTTPS responses and all three new icons available.
The six matching raids use the new catalogs, retain their prior website approval
and have verified event-specific SR links on their live Discord cards. All saved
choices/settings were preserved; catalog upgrades caused zero attendance renewals.

The audited recovery restored 21 prior confirmations across the affected runs,
including four in Psy's December 10 Barrow Deeps. That run now has nine confirmed
invitations and one declined; the four correction DM updates were delivered. The
declined response was preserved. No new player responses or blanket confirmations
were created. The temporary test database and SSH tunnel are removed after the
checks. Runtime roots:

- Web: `/home/wow-forever-discord-source-releases/forever-tokens-web-20261210-r1`
- Worker: `/home/wow-forever-discord-source-releases/forever-tokens-worker-20261210-r1`
- Build: `.next-forever-tokens-20261210-r1`

Other PM2 processes and their PIDs were preserved. Keep the prior dependency-owning
release because both new roots use its existing `node_modules`. No migration or
new dependency was required. Rollback after catalog publication must retain the
new optional faction metadata and attendance compatibility; do not activate an
older strict reader against the new bundles or erase player choices.
