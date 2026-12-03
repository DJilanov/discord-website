# Raid discovery and Discord links — December 3, 2026

## Initial link correction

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
- The crawler remained stopped. That initial link-only release sent no
  announcement or mass notification.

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

## What the visibility audit found before the rollout

The Forever schedule and forum are already public, included in newcomer default
channels, and selected by the Forever onboarding answer. The category is near
the top, with the schedule ahead of discussion. Repeating those configuration
changes would not address the reported friction.

The audit identified these presentation and discovery issues:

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

## Visibility improvements

1. The existing overview channel is named `forever-raid-signups`, with its ID,
   permissions, position and onboarding bindings preserved. Its topic explains
   the signup steps. The setup source uses the same maintained name and topic.
2. The overview highlights the next raid, then two upcoming runs, then the rest
   of the schedule. It provides an **Open next raid** button and direct Discord
   links. Actual signup totals lead, with selected roster and bench status
   separate. Accepted, registered, pending and benched players are counted once;
   applicants are never presented as confirmed seats. Named raid leaders take
   precedence over generic organizer account labels.
3. Both raid forums explain the player signup flow in their topics. Each raid
   retains its existing signup post, date-first title, tags and conversation.
4. Forever has one weekly roundup in its existing public discussion, covering
   the next **14 days** so players can plan ahead. It links to the original
   signup posts and live schedule, with no role or everyone mentions. Ordinary
   roster edits do not create more announcements. The existing opt-in daily
   reminder remains separate and retains its next-24-hour scope.
5. TBC uses the clearer shared overview and forum guidance. Its original
   Raid-Helper destinations remain authoritative. Weekly public roundups remain
   disabled for TBC.

## Weekly delivery and operation

`weeklyRoundupEditions` defaults to an empty list in the validated configuration.
Production enables only `["forever"]`. Roundups are due on Monday after
`digestHour` (18:00 Europe/Berlin); a restart or an initially empty schedule can
catch up later that same week. No backlog from earlier weeks is posted. There
must be a future, non-cancelled raid within 14 days. The daily opt-in digest
keeps its independent `digestsEnabled` setting.

Receipts use `weekly:<edition>:<Berlin Monday date>` in the existing private
delivery ledger. Intent is persisted before POST. An uncertain outcome is
reconciled against the last 100 discussion messages, matching bot, channel and
the weekly marker. One match records delivery; zero or multiple matches hold
the receipt for operator review. Held receipts are not automatically reposted.
This favors avoiding duplicate public announcements over blindly retrying a
possibly delivered message.

`scripts/kfc-raid-discovery.ts` previews the channel changes by default. Run it
with `--apply` as the service user, with the calendar worker stopped, to apply
the names/topics and enable Forever roundups. It preserves permissions and
checks actual policy equivalence despite Discord reordering overwrite entries.
It refuses mutating operations from a different state-directory owner.

The active calendar profile is `calendar-raid-visibility-20261203-r1`, source
commit `df23097`, with scoped source hashes and rollback configuration retained
privately under `raid-visibility-20261203/`. Website and signup-worker releases
are unchanged. Do not restore an old delivery ledger during rollback.

## Release checks

- 75 focused tests passed in the working source; 72 passed against an isolated
  copy of the exact committed source. The production profile's 58 tests passed
  on Linux as `wowforever`. The profiles retain different pre-existing tests.
- Scoped strict TypeScript, focused ESLint and diff checks passed. Coverage
  includes roster states, embed/button limits, timezones and year boundaries,
  restart recovery, missing/duplicate delivery evidence, disabled editions,
  foreign routes, role-mention rejection and named leaders.
- A live readback caught Discord trimming leading blank lines from the second
  card. The template now emits trimmed descriptions, with a regression test for
  both editions. The two affected panel receipts were reconciled against their
  exact recorded writes; the normal moderator-edit guard remains intact.
- Live API readback at 07:10 UTC verified the renamed channel, both forum topics,
  all eight original Discord raid links, the next-raid button and named leaders.
  Event dates, signup post IDs, all channel permission policies, positions,
  parents and onboarding defaults matched the before snapshot.
- The [first public roundup](https://discord.com/channels/1411533815356194968/1548519535177629707/1577944846377689150)
  contains all eight upcoming raids. Readback found exactly one weekly message,
  no role mentions and no everyone mention. The background cycle completed
  successfully, private state/config remained owned by `wowforever` with 0600
  permissions, and the active PM2 configuration was saved.

Desktop and mobile visual review with a newcomer account remains a manual
acceptance check. API permission and link verification do not establish how a
member's customized or collapsed sidebar looks.

References:
[Discord Forum Channels FAQ](https://support.discord.com/hc/en-us/articles/6208479917079-Forum-Channels-FAQ),
[Community Onboarding FAQ](https://support.discord.com/hc/en-us/articles/11074987197975-Community-Onboarding-FAQ),
[Scheduled Events](https://support.discord.com/hc/en-us/articles/4409494125719-Scheduled-Events).
Discord's Interested reminder remains separate from a character signup.
