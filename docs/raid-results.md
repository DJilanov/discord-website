# Passed raids and website completion

## Organizer workflow

On a Forever raid's existing website page, choose **Finish raid** in the top
toolbar. Select Full clear, Partial progress or Cancelled, enter the finish time
in your local timezone, and optionally add a recap and HTTPS combat-log link.
Full clears require a final-boss name and screenshot. Preview, review the public
content and confirm publication. An assistant's display name does not grant
account permissions: the existing event organizer controls this workflow.

Screenshots accept PNG, JPEG or WebP up to 20 MB, including 8K captures. The server
decodes the file, strips metadata, scales within 2560×2560 and stores WebP. Draft
images require organizer authentication. Published proof is served from our own
storage for Discord; previews never publish a result or finish an event. A
screenshot's stored checksum is checked again before full-clear publication.

Publishing a full clear closes the event and queues Discord delivery. The website
shows synchronization progress and a safe retry for held delivery. Full clears
produce a gallery card in Passed raids, with the screenshot, host/assistant,
recap, original signup and upcoming-raid links. Partial/cancelled reports keep
the raid listed without adding a successful-clear card. Corrections update the
existing card if one exists and adjust its outcome and counter. Reversing a full
clear restores the original signup. Neither time passing nor a partial result
removes a raid from the list; see [forum maintenance](raid-forum-maintenance.md).

## Records and synchronization

Migration `040_raid_results` adds an optional one-to-one result per event and the
`finished` lifecycle status. Only a full-clear publication sets this status;
a validated published outcome and proof establish success. Original signups, loot
snapshots, attendance replies and conversations are retained. Results use
versioned drafts, publication snapshots and append-only event audit records.

The raid worker claims delivery with a database lease. Ambiguous forum creation
searches bot-owned result markers; it holds for review when no unique receipt
can be recovered rather than blindly creating another post. Lost leases cannot
overwrite newer work. The counter counts delivered full-clear records once per
event. A database advisory lock serializes summary refreshes across workers.

After the result is delivered, the original signup is updated to Finished and
archived/locked. Completion guards prevent normal signup delivery and calendar
maintenance from reopening it. Pending reminders are cancelled, attendance
history is preserved, and finished runs leave upcoming lists. The calendar worker
also closes bound native Discord events using their supported status transitions;
terminal events are not reactivated. Historical screenshots remain referenced in
the publication audit so a pending correction does not break the existing card.

## Forum setup

Run the following from the deployed website release as its service account:

```sh
node_modules/.bin/tsx scripts/raids-results-setup.ts
node_modules/.bin/tsx scripts/raids-results-setup.ts --apply
```

The first command previews. Apply creates one `passed-raids` gallery in the
Forever category, using the existing raid forum's viewing permissions. Ordinary
members cannot create showcase posts directly. The bot publishes reviewed
website results; existing thread-reply permissions are retained. Cards default
to Date Posted. Full-clear, partial-progress and raid-name tags support filtering.

The pinned summary starts at zero documented Forever clears. Existing TBC raid
claims are not imported as evidence. Historical runs need their own dated result
and screenshot before they count.

Bindings are private in `.data/raid-results/config.json`. Setup takes an exclusive
lock, saves before/creation receipts and refuses duplicate unbound forums or
uncertain creates. For interrupted setup, inspect Discord, bind the confirmed
`forumId`/`summaryThreadId` in `setup.json`, clear the corresponding creating flag
and rerun. Never clear a creating flag and retry without checking the remote
outcome. Preserve this directory across releases; web and raid worker must share
the same binding. Draft/published image objects live in the existing private
storage backend, not the result configuration directory.

Discord may return permission overwrites in a different order between reads.
Setup compares their canonical order; actual permission, parent or identity
changes still stop creation for review.

The upload reverse proxy must allow at least 21 MB for the result endpoint.
Neither application dependencies nor authentication settings need to change.

## Verification

Focused unit tests cover rendering, mention suppression, honest counts, image
decoding/scaling, upload boundaries and foreign Discord destinations. Isolated
PostgreSQL tests cover organizer access, preview isolation, missing proof,
concurrent publication replay, immutable history, safe creation reconciliation,
corrections and uncertain-send holds. Run with a disposable local PostgreSQL on
port 55432; the integration test refuses other database endpoints:

```sh
node_modules/.bin/tsx --test tests/raid-results.test.ts
DATABASE_URL=postgresql://postgres@127.0.0.1:55432/postgres \
  node_modules/.bin/tsx --test tests/raid-results-db.integration.ts
```

Browser validation uses synthetic accounts and a separate preview database with
live Discord writes blocked. Production validation must not publish a fabricated
successful raid. Verify the empty forum, bindings, permissions, organizer controls
and actual result delivery on the first real clear.

Deploy web, raid worker and calendar completion handling together after the
additive migration. Preserve each worker's durable state links and use an isolated
generated Prisma client; do not regenerate dependencies underneath live processes.
Rollback application profiles only. Keep the migration, published results and
new signups instead of restoring an old database or delivery ledger.

## Initial production release — December 6, 2026

The live gallery is [Passed raids](https://discord.com/channels/1411533815356194968/1579191867843813380).
Its [pinned summary](https://discord.com/channels/1411533815356194968/1579191869932568751)
starts at zero documented clears. The first real full-clear publication will
exercise live result delivery; no fabricated clear was published to test it.

Application commits `a95c7f2`, `eaa3223` and `017c29b` provide the feature and
the setup/request-guard compatibility fixes. The initial web, raid worker and
calendar releases are respectively `raid-results-web-20261206-r1`,
`raid-results-worker-20261206-r1` and `raid-results-calendar-20261206-r1` under
`/home/wow-forever-discord-source-releases`. Each has a source manifest; the
calendar preserves its previously deployed native-signup integration.

The database owner applied migration 040 and registered its checksum in
`ForeverMigration`. The application role retains its existing permissions and
has SELECT, INSERT and UPDATE on the new result table. It was not granted schema
ownership. Future migration runs should recognize the existing checksum, not
reapply the SQL.

Web/calendar share `/home/wow-forever-discord/.data/raid-results`.
The raid worker retains its separate roster delivery state and links only its
`raid-results` directory to that binding. Preserve both roots and the generated
Prisma dependency overlay. Its remaining package symlinks still depend on the
`f0686674302cc93d7e579c15dcd15e0a081f16e6` dependency release; cleanup must retain
that release while referenced. The reverse proxy allows 21 MB uploads.

Validation passed: the Linux production build, 107 focused release tests,
11 disposable PostgreSQL checks, 12 isolated browser checks (including mobile,
accessibility and publication), and five public production browser checks.
The broader release test suite runs with `FOREVER_RAIDS_ACCESS_MODE=pilot` in its
test process so existing pilot-routing fixtures do not inherit production member
routing. No production access setting was changed. All nine upcoming events and
their signup/seat records matched the pre-deployment snapshot. Test services and
the disposable database were removed after validation.

Private deployment receipts and check logs are in
`.data/raid-results-20261206` on the server. They are operational records, not
public result content. Other PM2 applications were left running.

This rollout was followed by [permanent forum maintenance](raid-forum-maintenance.md),
which retains uncleared raids beyond their scheduled end and archives only full
clears. That document records the current releases and live verification.
