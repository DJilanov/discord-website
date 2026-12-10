# Forever raid SoftRes release — December 10, 2026

Status: verified; commit/push and live deployment in progress.

## Scope and policy

Release the Barrow Deeps player-award work together with researched Hyjal Summit
and Onyxia's Lair catalogs. Defaults remain DPS 2, Tank/Healer/Leader 3; consuming
adds exactly one SR. Leaders can edit the bases, grant player-specific extras
with reasons, or check **Automatically grant the consuming bonus (+1 SR) to
everyone** in event settings. Automatic consuming defaults off and does not stack
with a player's manually awarded consuming bonus. Removing it cannot silently
invalidate already-saved reserves. Leadership uses the higher base, not an extra
base award. The flag is stored with the validated role-reserve policy and is
covered by the existing immutable-settings and policy-revision guards.

The user authorized commit, push, deployment, adding SR links to confirmed
upcoming Forever raids, and an announcement. Preserve rosters, attendance
responses, event times, guild loot rules and existing HR declarations. Base
policy changes require players to review updated terms; do not fabricate replies
or consuming eligibility. Finished, cancelled and locked raids are excluded.

## Research and catalog provenance

All three catalogs explicitly remain partial and source-reported. No actual
client build, complete drop table, drop rates or equipment restrictions are
invented. Local 56-pixel icons are Blizzard item artwork obtained through the
public Wowhead icon CDN. Full tooltip statistics are outside this catalog import.

| Raid | Items | Evidence and limitations |
| --- | ---: | --- |
| Barrow Deeps | 21 | Explicit Wowhead boss/trash tables; three bosses have no reported items. |
| Hyjal Summit | 85 | 71 community-reported drops plus 14 additional notable drops from Wowhead's current guide; overlapping item/name/icon/quality/boss facts must agree. Council of Thorns has no listed drops. |
| Onyxia's Lair | 10 | Current Forever BiS reported drops. Nine item IDs also appear in Wowhead's table. Prestor's Stride is community-only. Wowhead explicitly warns about Classic contamination; the other uncorroborated legacy entries were not added. |

Sources captured at 15:00 UTC:

- <https://wowforeverbis.com/raids/hyjal-summit/>
  SHA-256 `a6623590fc1fcc0502969e0782c019a3726a5f97981861cca58e8a7ab0646c37`.
- <https://www.wowhead.com/forever/guide/raids/hyjal-summit/rewards-loot-item-levels>
  SHA-256 `74c27752b4f849515cc571149f9bd4b3c7b77295f342e196bff84559143c38b0`.
  The current page contains overview/notable-loot markup rather than the old
  per-boss table. Only literal strings and JSON metadata are read, never executed.
- <https://wowforeverbis.com/raids/onyxias-lair/>
  SHA-256 `bb6f9063f9850d87730fc40ca461f956e6b55a28acb6e5d461dcd88a640ad02e`.
- <https://www.wowhead.com/forever/guide/raids/onyxias-lair-overview>
  SHA-256 `b59ac3e6608f62b55e8ae92cc33d327ff7ac5158638f733f6762cc62342389b1`.

Community provenance uses its own `forever-community-loot-candidates.v1` schema.
Only the exact two reviewed raid URLs paired with their correct raid names are
accepted; it cannot claim complete coverage or client-observed evidence.
Wowhead, TBC and AtlasLoot source contracts remain distinct. Tier-token IDs and
other undisclosed loot are not inferred from set names or another WoW edition.

Offline refresh and dry-run:

```sh
npx tsx scripts/raids-community-catalog.ts --raid hyjal \
  --html /path/hyjal-community.html --wowhead-html /path/hyjal-wowhead.html \
  --captured-at ACTUAL_ISO_CAPTURE_TIME \
  --output content/raid-catalogs/forever/hyjal-summit.json --report artifacts/hyjal-review.json
npx tsx scripts/raids-community-catalog.ts --raid onyxia \
  --html /path/onyxia-community.html --captured-at ACTUAL_ISO_CAPTURE_TIME \
  --output content/raid-catalogs/forever/onyxias-lair.json --report artifacts/onyxia-review.json
npm run raids:loot:import -- content/raid-catalogs/forever/hyjal-summit.json
npm run raids:loot:import -- content/raid-catalogs/forever/onyxias-lair.json
```

## Release operations

Apply migrations 045 and 046 and activate the tested web/worker together before publishing
these new schemas. Reuse the isolated candidates already prepared for Barrow;
do not reinstall dependencies or create more large release copies. Capture
current PM2 profiles, durable-state targets, application health and log offsets.
Keep other services running. After policies use the new fields, rollback requires
a compatible forward fix rather than erasing live policies or SR choices.

Publish catalogs through the owner stage/review flow. Update only matching
future/open Forever raids that have no catalog, SR choices or existing item HRs;
abort on incompatible state instead of overwriting it. Record owner authorization
in audits even when the listed organizer is another raid leader. Updated cards
must expose their event-specific `/reserves` links. Verify Discord deliveries and
website links before posting the announcement; save message receipts to avoid
duplicate notices on retries.

Private source captures, reports, release manifests and operational receipts:
`.data/forever-raid-loot-20261210/`. Unrelated concurrent changes are excluded.

## Checks

73 focused unit tests, 47 native Discord database checks, 15 canonical database
checks, scoped strict TypeScript and ESLint passed. The desktop/mobile Playwright
flow passed with accessibility checks, saved reserves, player awards and an
automatic-consuming settings edit. The editor now waits for refreshed server
state before closing, preventing immediate actions against stale settings.
The production candidate passed a full Webpack build, including application type
checking. Test databases are isolated on loopback port 55432; none of these tests
write to production.

The initial catalog publication caught the older database edition constraint,
which only admitted Wowhead/AtlasLoot schema names. Migration 046 explicitly
admits the two reviewed Forever community raid/source pairs with partial
coverage, retaining the existing Forever and TBC branches. The added database
case publishes both actual catalogs and rejects a different raid, unsafe source
or complete-coverage claim. No event settings changed during that failed first
publication attempt. The nullable award migration remains unchanged after its
production application.
