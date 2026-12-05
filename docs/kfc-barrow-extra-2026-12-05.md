# Extra daytime Barrow Deeps — December 5, 2026

Added a separate run because the December 11 morning raid was oversubscribed.
The original eight raids and their existing signup records were preserved.

| Setting            | Published value                              |
| ------------------ | -------------------------------------------- |
| Date               | Tuesday, December 15, 2026                   |
| Server time        | 13:00–15:00 CET (12:00–14:00 UTC)            |
| Raid               | Barrow Deeps, Normal, 10 players             |
| Leader / assistant | DJ / Vargos                                  |
| Role caps          | 2 tanks, 2 healers, 6 damage                 |
| Signup             | Open registration, leader selects the roster |
| Loot               | Existing shared Forever raid rules           |

- [Discord signup](https://discord.com/channels/1411533815356194968/1578675070874689727/1578675070874689727)
- [Website signup](https://www.wowforeverdiscord.online/raids/cmxa3dsib0000ie4ssiselisa)
- [Discord Event](https://discord.com/events/1411533815356194968/1578675072242159697)

Players sign up for this run separately. No existing signup was transferred or
copied. The same shared rule post is linked; no duplicate policy was published.

## Source and publication

Source commit `372136f` adds campaign key `2026-12-15-barrow-daytime` and records
the owner's December 5 authorization. The publisher accepts `--key` to select
only that run, validating unknown keys before any writes. Existing receipt and
request-key protections remain in place. The 13:00 slot is described as daytime
in both the signup and Discord Event, using the existing Morning/daytime tag.

The schedule and weekly roundup now allow up to ten entries, bounded by
Discord's description limits. All nine opening-week raids fit at their actual
published lengths. The existing weekly roundup was edited to include the new
slot, without posting another announcement or mentioning roles.

Only the calendar worker moved to `calendar-barrow-extra-20261205-r1`. Its
source manifest records the scoped code, TypeScript path configuration and
artwork manifests needed by the publication imports. Website and signup-worker
releases were retained.

## Operational compatibility

The standalone calendar profile's raid service expected a roster-publication
Prisma delegate absent from the deployed client. Creation had succeeded, but
the subsequent read failed before forum or native-event publication. Publication
resumed the same saved event ID through the deployed website's raid service;
no duplicate event or database migration was needed.

The retained operator bundle uses that deployed service and its generated
client, plus the scoped publisher/data changes and current raiding configuration
schema. Keeping the current schema prevents older operator code from dropping
new settings such as weekly roundups when saving a native-event binding.

Future publication operators must use a complete application profile with a
matching service, Prisma client and database schema. Do not treat the lightweight
calendar profile as a general application host. Run mutating operators as
`wowforever`, hold the existing store lock, and preserve the delivery ledger.

Private before/after snapshots, the compatible operator bundle, publication
receipts, Linux tests and calendar rollback configuration are retained under
`.data/barrow-extra-20261205/` on the server. They are excluded from Git.

## Verification

- 66 focused tests passed locally and in the Linux candidate. Focused ESLint,
  scoped strict TypeScript with the application's auth declarations, and diff
  checks passed.
- Tests cover selecting only the extra run, rejecting unknown keys, daytime
  wording, all nine entries appearing in both overviews, and Discord size limits.
- Live reads verified the canonical start/finish, capacity, leaders, native
  Discord Event and original signup post. All existing event settings and signup
  identities were compared with the before snapshot; concurrent new signups were
  allowed without treating them as a preservation failure.
- The automatic schedule refresh lists all nine raids, including the new signup
  link. The worker is online with an empty fresh error log; PM2 was saved.
- The public signup page returned HTTP 200 and metadata for December 15 at
  13:00 Central Europe. The public KFC calendar API returned nine events with the
  correct new slot and Discord destination.
