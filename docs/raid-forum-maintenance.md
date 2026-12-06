# Maintained Forever raid order

Forum `1565932273944231957` uses Recent Activity. The existing raid worker checks
its actual cards against the canonical website start times. It promotes the
smallest necessary prefix in reverse date order, so the resulting rows are
nearest first. Equal starts use the event ID as a stable tie breaker. The pinned
chronological schedule remains available too.

A raid stays listed until the organizer publishes a **Full clear**, with a
final-boss name and screenshot. Scheduled end times do not remove cards or hide
uncleared raids from the schedule. Partial/cancelled result reports do not count
as clears and do not archive the signup. Correcting a previously published clear
to partial progress restores its original signup and removes its clear count.
Only full clears complete the associated native Discord event. Successful result
delivery archives the original signup and publishes its proof in Passed raids.

The worker reopens ordinary inactivity archives while a raid lacks a clear.
Moderator locks are held for review, never overridden by the ordering worker.
Existing thread IDs, signups, attendance records and player conversations stay
intact. The worker does not recreate raids to manipulate their creation dates.

Discord supports only activity or creation sorting, not an event-date comparator.
Maintenance repairs the real card order after activity; it cannot prevent the
brief movement before its next cycle or override a member's personal sort choice.
Choose **Sort → Recent Activity** once if the client remembers Date Posted.

Checks are throttled to once per 15 seconds inside the existing raid worker loop,
with at least 30 seconds between ordering batches. Quiet, correctly sorted lists
produce no new ordering notes. Repairs suppress mentions and push notifications
and replace only the worker's previous ordering note. Ordinary unread badges can
still appear. Other raid messages and the pinned guide are never deleted.

## Runtime and recovery

No additional process or migration is required. `scripts/raids-discord-worker.ts`
runs maintenance after result delivery, using the existing Passed raids binding.
State and receipts live in `.data/raid-forum-maintenance` under the raid worker's
existing durable data root; do not replace that root during deployment.

Each note's nonce and timestamped content are saved and synced before sending.
Discord can omit nonces on subsequent reads. If a response is lost, the next
cycle matches its unique timestamped content and bot ownership, checking the
nonce too when available and excluding the previous known note. Ambiguous or missing matches hold for operator review rather than
creating duplicates. Inspect `state.json` and the private operation journal,
verify the remote outcome, and reconcile the existing receipt. Do not clear an
uncertain receipt just to force another post. Definite HTTP rejections remain
retryable. Deleting an earlier ordering note rechecks its author, content and
nonce when returned by Discord; edited notes and foreign messages are preserved.

## Checks

`tests/raid-forum-order.test.ts` exercises every six-card permutation, ties,
idempotency, note rotation, lost responses, unresolved receipts, rate limits,
expired raids and moderator locks. `tests/raid-results-db.integration.ts` checks
that partial results do not archive, corrections restore the signup, and an
uncleared raid older than the previous seven-day cutoff remains in the schedule.
The integration suite requires disposable PostgreSQL on localhost port 55432.
