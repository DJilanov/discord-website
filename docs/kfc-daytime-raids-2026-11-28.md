# Daytime raid reschedule — November 28, 2026

Superseded December 2: the owner restored the 11:00 starts following the poll.
See [the current morning schedule](kfc-morning-raids-2026-12-02.md).

The owner requested later daytime starts following night-shift player feedback.
The three existing Forever opening-week runs moved two hours later. All times
below are server time, **CET (UTC+1)** in December. Discord timestamps continue
to display each reader's local timezone.

| Date | Raid | New slot | Leader / assistant |
| --- | --- | --- | --- |
| December 11, 2026 | Barrow Deeps | 13:00–15:00 | DJ / Vargos |
| December 14, 2026 | Onyxia | 13:00–13:30 | DJ / Vargos |
| December 14, 2026 | Hyjal | 13:30–15:30 | DJ / Vargos |

Hyjal remains immediately after Onyxia, with its separate signup. The evening
runs retain their existing dates and times. This schedule supersedes the daytime
times in the [October opening-week release](kfc-raiding-release-2026-10-31.md).

## Applied changes

The normal raid service validated and edited all three canonical events in one
database transaction. Their start, finish, signup deadline and reserve deadline
each moved by exactly two hours. Titles and descriptions now say Daytime rather
than Morning; Onyxia's text points to Hyjal at 13:30 ST. The opening-week source
and native-event publication copy match the new schedule. Existing publication
receipts remain intact; the initial publisher was not rerun.

All **21 existing signup records** were compared inside the transaction and
preserved exactly, including withdrawn records. Event IDs, original Discord post
IDs, leadership, capacity, loot settings, audience and ownership were retained.
The existing edit guards, version checks, policy revision and audit trail ran
normally. Public visibility was explicitly reaffirmed for these owner-requested
updates to previously published KFC events. No general approval rule changed.

## Verification

- All eight canonical events remain; the five other raids' settings are unchanged.
- No new overlap with the organizer's other scheduled raids.
- Three original signup cards delivered the new event versions: Barrow Deeps 11,
  Onyxia 14 and Hyjal 16.
- All three forum titles, native Discord Event names/start/finish fields and the
  pinned Forever schedule were read back at the new times.
- Native descriptions were updated in place; their live signup summary blocks
  were preserved. No Event, signup post or channel was recreated.
- All three website signup URLs returned HTTP 200 with their new titles.
- The community calendar feed and KFC calendar API returned HTTP 200 and the new
  starts and finishes; KFC reported a live managed feed.
- Six opening-week source tests and focused ESLint passed. The tests retain the
  exact eight-slot schedule and sequential Onyxia/Hyjal handoff checks.

Private before/after snapshots, the scoped operation and readback receipts are in
`.data/raid-time-20261128/` on the server. They are excluded from Git because they
contain signup records. No application rebuild or worker restart was needed for
the live schedule change.
