# Raid date ordering in Discord forums

## Live behavior

Both raid forums now have a pinned **Upcoming raids · Closest first · How to
sign up** post. The existing pinned guide and message IDs are retained:

- [Forever](https://discord.com/channels/1411533815356194968/1565932275265441916/1565932275265441916)
- [TBC](https://discord.com/channels/1411533815356194968/1565932310258516109/1565932310258516109)

The first embed lists upcoming raids by scheduled start, with direct Discord
signup links, member-local times, current interest/selection counts and a next
raid button. The original signup walkthrough follows it. Forum topics point to
the pinned list. Forever currently has nine upcoming runs; TBC has no upcoming
runs from the configured calendar sources and displays the explicit empty state.

The calendar worker maintains the list during normal synchronization and after
rescheduling. It excludes finished and cancelled runs, uses a stable key to
resolve equal start times, and shows a warning with the last known schedule if
source refresh fails. Ordinary roster updates edit the same message. Moderator
edits, changed ownership, an unpinned guide, or a moderator lock hold that index
for review rather than silently overwriting the change.

## Discord limitation and preserved data

[Discord's forum sort modes](https://github.com/discord/discord-api-docs/blob/main/developers/resources/channel.mdx#sort-order-types)
are recent activity or newest creation time. They cannot sort existing cards by
an event date embedded in a title. The individual cards therefore retain
Discord's native creation ordering; the pinned index supplies chronological
navigation. No claim is made that the native cards themselves were reordered.

No raid thread was recreated, bumped or removed. Original signup destinations,
calendar identities, conversations, event settings and existing signup rows
were preserved. Forum parents, positions and permission policies are unchanged.
Only the existing pinned guide titles/messages and forum guidance were edited.
No announcements, member DMs or role pings were added.

## Implementation and verification

- `lib/kfc-raiding/forum-schedule.ts` composes the existing schedule renderer and
  signup guide, validates the owned pinned destination and updates it in place.
- `lib/kfc-raiding/sync.ts` maintains both indexes, handles stale-source display
  and records held forum indexes without preventing other calendar updates.
- Setup and channel guidance use the same maintained title/topic.
- Eight regression tests cover ordering, moved dates, edition/status filtering,
  empty and delayed states, Discord limits, idempotency and moderator changes.
- All 66 focused local tests and 65 tests in the compatible Linux release
  passed. The release preserves its pre-existing test set. Focused ESLint,
  scoped strict TypeScript locally and on Linux, and diff checks passed.
- Live readback verified all nine Forever links and timestamps in chronological
  order, both pinned identities, unchanged signup instructions, worker checksum
  receipts and a fresh successful background cycle. Original raid settings and
  signup rows match the before snapshot. One additional signup during the work
  was independently matched to that member's normal signup audit and accounts
  for its event's version increment.
- Discord API checks establish content and configuration; a desktop/mobile
  screenshot review was not performed.

## Release and rollback

Source commit `5b8e9c5` was pushed before activation. Only
`kfc-community-calendar` moved to
`calendar-forum-order-20261206-r1`; the website and signup-worker processes
remained on their existing releases. The new profile overlays the committed
change onto `calendar-barrow-extra-20261205-r1`. Hash verification confirmed
that files outside the explicit overlay stayed identical, including earlier
production compatibility fixes. Generated dependencies remain shared.

The previous profile and PM2 rollback configuration are retained under the
private `.data/raid-forum-order-20261206/` operation directory, along with source
hashes, test output and readback receipts. To roll back, stop only the calendar
worker and start its saved rollback configuration. Preserve the current durable
state and publication receipts; do not restore an old ledger over new signups.
The pinned posts remain usable snapshots until synchronization resumes.

Run mutations as the `wowforever` service user (999:995). The live state remains
owned by that user with mode 0600. Private operation files are excluded from Git.
