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

Publishing closes the event immediately and queues Discord delivery. The website
shows synchronization progress and a safe retry for held delivery. Full clears
produce a gallery card in Passed raids, with the screenshot, host/assistant,
recap, original signup and upcoming-raid links. Partial/cancelled reports close
the run without adding a successful-clear card. Corrections update the existing
card if one exists and adjust its outcome and counter.

## Records and synchronization

Migration `040_raid_results` adds an optional one-to-one result per event and the
`finished` lifecycle status. Finished does not imply a full clear. A validated
published outcome and proof establish that separately. Original signups, loot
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
