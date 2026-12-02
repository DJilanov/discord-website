# Morning raid schedule restored — December 2, 2026

The owner requested restoration of the earlier starts because the poll favored
11:00 over 13:00. This supersedes the
[November 28 daytime schedule](kfc-daytime-raids-2026-11-28.md). All times are
server time, **CET (UTC+1)** in December. Discord displays member-local timestamps.

| Date | Raid | Restored slot | Leader / assistant |
| --- | --- | --- | --- |
| December 11, 2026 | Barrow Deeps | 11:00–13:00 | DJ / Vargos |
| December 14, 2026 | Onyxia | 11:00–11:30 | DJ / Vargos |
| December 14, 2026 | Hyjal | 11:30–13:30 | DJ / Vargos |

Hyjal follows Onyxia with a separate signup. The five evening runs retain their
existing settings. Titles and descriptions again say Morning, and Onyxia's text
points to Hyjal at 11:30 ST. The opening-week source, native-event publication
copy and source tests match these restored times.

## Applied change and preservation

The normal raid service validated the three edits in one transaction. Each
start, finish, signup deadline and reserve deadline moved exactly two hours
earlier. Existing version checks, authorization, policy revisions and audit
history remained active. Public visibility was reaffirmed for these explicitly
owner-requested edits to existing KFC community events; no general approval or
channel-permission rule changed.

All **35 existing signup records**, including withdrawn records, were compared
inside the transaction and preserved exactly. Event IDs, original signup post
IDs, native Discord Event IDs, ownership, audiences, capacities, loot settings
and leadership were retained. No raid, post or channel was recreated, and the
initial campaign publisher was not rerun.

## Verification

- All eight canonical events remain, with no organizer schedule overlap. A final
  comparison verified the other five raids' schedule and policy settings.
- Original signup posts delivered the new versions: Barrow Deeps 19, Onyxia 19
  and Hyjal 20.
- Discord readback verified all three forum titles, signup-card start/finish
  timestamps, native Event names/start/finish fields and the pinned schedule.
- Native descriptions again identify morning runs. Their live signup summary
  blocks were preserved while updating the wording.
- The community calendar feed and KFC calendar API returned HTTP 200 with all
  three restored starts and finishes; KFC reported a live managed feed.
- All three public signup URLs returned HTTP 200 with their Morning titles.
- Six opening-week tests, focused ESLint and diff checks passed, including the
  exact eight-slot schedule and sequential Onyxia/Hyjal handoff.

Private before/after snapshots, scoped operation scripts and readback receipts
are retained under `.data/raid-time-20261202/` on the server. They are excluded
from Git because they contain signup records. The live schedule update required
no application rebuild or worker restart.
