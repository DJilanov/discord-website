# Raid discovery and Discord links — December 3, 2026

## Delivered

The [Forever schedule](https://discord.com/channels/1411533815356194968/1565932272631283853/1565932279027466271)
now opens each raid's existing Discord signup post. The shared schedule renderer
and future opt-in digests use the same destination resolver for Forever and TBC.
Delivered discussion wrappers take precedence when present; otherwise the link
uses the original post's guild, channel and message IDs. Pending or held wrappers
do not replace a working original signup destination. Browser signup links inside
the individual raid cards remain available.

The defect affected native KFC signup posts because they do not need an extra
wrapper receipt. The previous fallback treated the absence of that receipt as a
reason to use the website. No signup records, event dates or channel permissions
were changed by this correction.

Code commit: `9793b39f87e231c04cae922e3ace04a5346fc503`.
Only `kfc-community-calendar` was switched to the tested source profile
`calendar-discord-links-20261203-r1`. The website and signup worker stayed on
their existing releases.

## Verification and operations

- Nine regression tests cover native links, other group types, wrapper states,
  explicit and legacy guild IDs, and digest delivery with opt-in mention limits.
- All 43 focused tests passed locally and in the Linux release as `wowforever`.
  Focused ESLint, scoped strict TypeScript and diff checks passed locally.
- Live API readback at 06:21 UTC verified all eight raid title links and all four
  navigation buttons target Discord. The overview remains pinned and shows a
  current successful refresh. Morning starts remain 11:00 CET, with December 14
  Hyjal following Onyxia at 11:30.
- A later background cycle succeeded after the new worker started. Its fresh
  error log was empty, and its PM2 configuration was saved.
- The crawler remains stopped. No announcement or mass notification was sent.

A root-run manual schedule operation had replaced the private raiding state
with a root-owned file, preventing the service from refreshing it. Ownership of
that file and its affected journal was restored to `wowforever` (999:995), with
0600 permissions and unchanged contents. Successful background writes retained
that ownership. Future mutating operators must run as `wowforever`; root's
ability to read the state does not establish that the service can read it.

Private readback receipts, Linux test output, source hashes and both PM2
activation/rollback configurations are retained under the service data directory
at `raid-links-20261203/`. They are excluded from Git. To roll back, stop only
the calendar process, start its saved rollback configuration, verify ownership
and live refreshes, then save PM2. Do not copy private credentials into a release
or overwrite the durable state with an old snapshot.

## What the visibility audit found

The Forever schedule and forum are already public, included in newcomer default
channels, and selected by the Forever onboarding answer. The category is near
the top, with the schedule ahead of discussion. Repeating those configuration
changes would not address the reported friction.

The remaining presentation and discovery issues are:

- The schedule name does not explicitly say signups, and its topic is empty.
- Forum guidance explains how organizers should post, rather than how a newcomer
  joins. Separate raid channels used to advertise each run in the sidebar;
  consolidated posts require members to open the forum or overview.
- Inactive forum posts can move into Older Posts. The existing worker already
  reopens eligible future owned posts while respecting moderator locks. This
  still does not make every raid a permanent top-level sidebar entry.
- The overview gives all eight raids similar emphasis. Its leading confirmed
  count can make active recruitment look empty: one Barrow Deeps run had
  **15 registered and zero selected** at readback. That is not zero interest,
  and it is also not 15 confirmed seats in a ten-player raid.
- The existing digest is enabled for 18:00 Europe/Berlin, at most once per
  edition/day, covering the next 24 hours and mentioning only opt-ins. There
  were 23 Forever subscribers. That reminder does not advertise next week's
  schedule to the wider community.

## Recommended next delivery — planned, not applied

1. Rename the existing overview channel to `forever-raid-signups`, preserving
   its ID, permissions and onboarding bindings. Add a plain topic: “Upcoming
   raids — open a raid, press Sign up, choose your character.” Update maintained
   display names wherever necessary.
2. Put the next raid first, followed by two upcoming runs and the remaining
   schedule. Each entry should show local date/time, difficulty, leader and a
   direct Discord signup link. Lead with the real signed-up count; show roster
   selection and bench status separately. Do not subtract unselected applicants
   from capacity or advertise them as confirmed places.
3. Keep the existing forum as the single conversation per raid. Put the signup
   instructions in its guidance and retain date-first titles and useful tags.
   The overview and any announcements must link to the same authoritative post.
4. Add one weekly roundup in the existing public Forever discussion, linking to
   that week's posts without `@everyone`. Retain the opt-in day-before digest.
   Ordinary roster edits should not generate announcements. Persist delivery
   receipts so worker restarts cannot duplicate the weekly message; suppress it
   when there are no eligible runs. This notification change is not yet enabled.
5. Apply the same structure to TBC after checking its live authoritative signups;
   preserve existing Raid-Helper destinations and avoid duplicate registrations.

The rollout should be checked on desktop and mobile with a newcomer account:
the next raid is findable from the channel list, its date and signup action are
clear, and the action opens the correct Discord post. Verify that cancelled,
finished, full and unselected-roster cases remain honest; another worker refresh
must preserve all links. Public recruitment must not expose guild-only chats.

The proposed visibility changes above have not been published. This release
only repairs schedule/digest destinations and restores automatic refreshes.

References:
[Discord Forum Channels FAQ](https://support.discord.com/hc/en-us/articles/6208479917079-Forum-Channels-FAQ),
[Community Onboarding FAQ](https://support.discord.com/hc/en-us/articles/11074987197975-Community-Onboarding-FAQ),
[Scheduled Events](https://support.discord.com/hc/en-us/articles/4409494125719-Scheduled-Events).
Discord's Interested reminder remains separate from a character signup.
