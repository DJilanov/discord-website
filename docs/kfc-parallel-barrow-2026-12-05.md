# Parallel semi-hardcore Barrow Deeps groups

## Owner-requested change

Psyrogue's existing 10-player Barrow Deeps event now runs alongside DJ's
semi-hardcore group on **10 December 2026, 20:00–22:00 ST/CET**
(`19:00–21:00 UTC`). It was previously the normal run on 12 December.
Psyrogue remains the organizer and leader; DJ remains the assistant.

The campaign key `2026-12-12-barrow-evening` deliberately remains stable.
Its date is a historical identifier, not the current start date. Replacing
that key or rerunning publication with a new key could create a duplicate.
The shared loot-policy link and semi-hardcore preparation requirements remain.

## Signup handling

- DJ's event: `cmvvvpb12000l5o4styu9a0sl`.
- Psy's event: `cmvvvoube000c5o4sxo9a5k23`.
- DJ's ten selected players and their roster positions were preserved exactly.
- Five waiting signups were transferred. Four destination rows were created;
  the fifth player already had a matching destination signup and was merged.
- Original source rows remain as withdrawn history. No signup was deleted.
- All existing destination rows, including a previous withdrawal, were retained.
- Psy has eleven registered players awaiting selection and no selected players.
  Capacity remains ten; registration does not guarantee a seat.
- Two pre-existing destination signups overlap with DJ's selected roster.
  Their removal requires the owner's outstanding cleanup choice.
- Original acknowledgement timestamps and policy hashes were preserved as
  historical evidence. They were not changed to imply acceptance of the revised
  event. The normal policy acknowledgement requirement still applies before
  the final roster can be locked.

Transfers and rescheduling committed in one database transaction with event-row
locks, version guards, duplicate checks and owner-attributed audit records.
Settings validation used the deployed raid service in a rolled-back savepoint;
the actual administrative audit identifies the requesting owner.

## Existing Discord publications updated

- Signup thread/message: `1565939796671471729`.
- Native calendar event: `1565939797791473696`.
- Schedule message: `1565932279027466271` in `1565932272631283853`.
- Existing weekly roundup: `1577944846377689150` in `1548519535177629707`.

The thread title, semi-hardcore tag, signup card, native start/end/title/details,
schedule and weekly roundup were updated in place. No new posts, role pings or
direct messages were sent. Existing signup URLs and calendar-event identities
remain valid. Other Barrow Deeps events were checked and left unchanged.

## Verification and release

- Eight focused opening-week tests passed, including a regression check for the
  parallel start, duration, capacity, assistant and semi-hardcore requirements.
- Focused ESLint and `git diff --check` passed.
- A transactional preview exercised validation and rollback before application.
- Production readbacks confirmed all five transfers, preserved selected and
  existing destination rows, duplicate prevention, organizer access, policy
  acknowledgement state and both signup messages at the delivered versions.
- Discord readbacks confirmed the existing thread, native event, schedule and
  roundup contents after editing.
- Public calendar returned HTTP 200 with both runs at the same time and counts
  of ten selected for DJ and eleven registered for Psy. Both raid pages returned
  HTTP 200 with the revised semi-hardcore metadata; roster access requires login.

Source change: `f63a443`, pushed before the live data change. This was an existing
event/data update, so no web rebuild or process restart was necessary. The
compatible live application and workers remain in service. Private snapshots,
preview, application receipts and verification reports are stored under
`.data/parallel-barrow-20261205/` on the server, outside Git, with restricted
permissions. Apply scripts guard the original versions and must not be rerun
as a fresh operation.
