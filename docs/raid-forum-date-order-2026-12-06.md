# Raid date ordering in Discord forums

## Live behavior

The Forever forum defaults to **Recent Activity** (`default_sort_order: 0`).
The raid worker maintains actual cards in ascending scheduled-date order after
activity, additions and rescheduling. It rotates its own silent ordering notes
only when order needs repair. See [the maintenance workflow](raid-forum-maintenance.md).
The earlier Date Posted rollout below is historical and did not meet this requirement.
Members who previously selected Date Posted must choose Recent Activity once;
Discord preserves individual client preferences.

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
an event date embedded in a title. The initial index rollout retained native
creation ordering and supplied chronological navigation only. That did not
satisfy the owner's request to sort the individual cards. The follow-up below
changes the Forever forum's actual card ordering.

The initial index rollout did not recreate, bump or remove raid threads. Original signup destinations,
calendar identities, conversations, event settings and existing signup rows
were preserved. Forum parents, positions and permission policies are unchanged.
That rollout edited only the existing pinned guide titles/messages and forum guidance.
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

## Earlier follow-up: individual Forever cards using activity

The owner clarified that the cards themselves must appear closest first in
forum `1565932273944231957`. A pinned index alone was insufficient.

The forum default was changed to **Recent Activity** (`default_sort_order: 0`). A single
schedule confirmation was added to each of the nine existing raid threads, in
reverse start-time order. Each note includes the actual member-local start,
raid leader and signup instructions. All nine notes use empty allowed mentions
and `SUPPRESS_NOTIFICATIONS` (4096), preventing push/desktop notifications;
ordinary unread badges can still appear. No repeated bumping job was enabled.

The resulting activity order is:

1. December 10, 20:00 CET — Psy's Barrow Deeps.
2. December 10, 20:00 CET — DJ's Barrow Deeps.
3. December 11, 11:00 CET — morning Barrow Deeps.
4. December 11, 20:00 CET — semi-hardcore Hyjal.
5. December 13, 20:00 CET — normal Hyjal.
6. December 14, 11:00 CET — morning Onyxia.
7. December 14, 11:30 CET — morning Hyjal.
8. December 14, 20:00 CET — evening Onyxia.
9. December 15, 13:00 CET — daytime Barrow Deeps.

Live readback checked the forum's sort mode and every thread's latest message
ID, then verified that descending activity IDs produce the start-time order
above. All original thread IDs, forum permissions, position and parent were
retained. Canonical raid settings and signup rows were compared immediately
before and after the operation and were identical. The existing pinned guide
remains pinned. TBC's native card sorting was not changed by this follow-up.

That was an activity-based arrangement, not a persistent custom date comparator.
New replies could move a raid card to the top again. It has been superseded by
the stable creation-order default below. The pinned index remains the
automatically maintained chronological reference.

Private preview, before snapshot, per-note creation receipts, nonce recovery
guards and verified ordering are under
`.data/raid-forum-order-20261206/cards/`. The one-off operation does not change
application code or require restarting any application. A repeat with the same
receipt cannot post duplicate notes; later activity is reported for review.

## Superseded follow-up: stable cards and chronological pinned schedule

The owner chose stable cards after activity updates disturbed the earlier
arrangement. Only Forever forum `1565932273944231957` was patched from
`default_sort_order: 0` to `1` using the existing authenticated operator client.
The operation rechecked the destination before writing and compared all parsed
forum settings after writing; only the sort default changed. Permissions, topic,
tags, layout, parent, position and inactivity settings were preserved.

Live readback verified that the existing guide `1565932275265441916` remains
pinned, the calendar worker is current, and all nine upcoming raid links and
timestamps match its maintained schedule in ascending start-time order. No
threads were recreated, messages posted, signups written, or applications
restarted. TBC was not changed. The setup command already creates raid forums
with this default; no application code or deployment was needed.

Members who explicitly selected Recent Activity should choose
**Sort → Date Posted** once. This is a channel default, not a restriction on
members' personal sort choices. New posts appear by their creation time, so the
pinned schedule is the authoritative closest-first view.

Private before snapshots and API readback evidence are under
`.data/raid-forum-stable-20261206/` on the host. A rollback, if requested, changes
only `default_sort_order`; it does not restore old roster or schedule records.
