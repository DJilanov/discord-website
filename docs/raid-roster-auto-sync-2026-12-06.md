# Automatic updates to published rosters

## Behavior

After the leader's first roster publication, the Discord worker automatically
keeps that roster current as players are selected, removed, transferred or
updated. The existing public roster message is edited in place. Its player list
comes from the current selected signups; publication snapshots remain immutable
audit evidence.

Newly selected players receive an attendance-confirmation request with the
published preparation details. Existing confirmations and pending requests keep
their identities, versions and reply deadlines when their terms are unchanged.
Changes to a player's character, role or raid terms require a fresh reply.
Ordinary group moves preserve the confirmation. Removed players are reconciled
through the existing revoked-invitation workflow.

The first publication still requires the leader to review the preparation and
reply deadline. Registered/pending applicants are not selected automatically or
sent attendance invitations. Final locked rosters keep the explicit amendment
workflow. The new-send pause and each player's DM preferences remain effective.

New replacement requests reuse the published reply deadline while it is open.
If that deadline has passed, only those new/revised requests use the configured
signup deadline, capped before the raid starts. Existing requests keep their
original deadlines. Unchanged expired requests are not renewed repeatedly.

The public card includes only current selections who have not declined or been
removed. Declined and removed names are also hidden from the signup post after
publication; their attendance records and organizer history remain unchanged.
Its confirmation denominator counts only the displayed selections. The
signup-open label follows the actual event status and signup deadline. A
selected player whose invitation is not yet available is
shown as awaiting an attendance request, avoiding a claim that one was sent.

## Implementation

- `lib/raids/roster-sync.ts` reconciles selected players against published offers
  under the event row lock, appends an automatic publication when needed, and
  queues only new/revised invitations. Unchanged cycles create no publications
  or invitations. Concurrent checks converge on one request.
- `lib/raids/roster-attendance.ts` projects current signup characters and roles
  with their attendance states, including historical declines and removals.
- The notification worker runs synchronization before existing invitation
  reconciliation/delivery. The announcement worker then edits its existing
  roster message using the current projection and durable receipt.
- Invitation reconciliation accepts an optional event filter for targeted
  operations and isolated verification; default worker behavior is unchanged.

No schema, dependency, access-control or signup-admission changes were needed.
Automatic actions are audited as `system:roster-sync`, linked to the prior
authorized publication. Discord delivery retains the existing nonce, receipt,
membership, opt-out and uncertain-outcome protections.

## Verification and release

Source commit `891df21` was pushed before activation. All 85 combined Linux tests
passed, including 38 PostgreSQL integration checks and 47 unit/presentation
checks. They cover replacements in all admission modes, concurrent checks,
unchanged confirmations, removed/reselected players, no first-publication side
effects, paused sending, deadline fallback, immutable publication records,
message reuse, correct confirmation totals and private-reason exclusion.
Scoped strict TypeScript passed locally and in the Linux candidate. Focused
ESLint and diff checks passed.

Only `wow-forever-raids` moved from
`roster-replacement-signups-worker-20261206-r1` to
`roster-auto-sync-worker-20261206-r1`. Website and calendar PIDs were preserved.
The worker retains its exact dependency installation, private environment and
durable state links. Its durable `.data` resolves to the retained
`raid-roster-confirmations-20261101/.data` directory; do not assume all worker
receipts live in `/home/wow-forever-discord/.data` or delete that referenced
release during cleanup.

Live readback for DJ's December 10 Barrow Deeps verified:

- The same [roster message](https://discord.com/channels/1411533815356194968/1565939887604244533/1578872579152805959)
  now includes Windfurrious. Its ID is unchanged.
- Windfurrious' attendance request was delivered, with a pending reply at the
  initial readback. The ten selected signup identities remain present.
- The ten pre-existing invitation identities, versions and terms were
  preserved, including all five existing confirmed replies.
- The card shows the correct 5/10 confirmation total and open signups.
- The fresh worker log has no exceptions, automatic-sync holds or public roster
  update failures. PM2's updated configuration is saved.

Before/after evidence, source hashes, test output and activation/rollback
profiles are private under `.data/roster-auto-sync-20261206/` on the server.
Rollback changes only the worker process profile; preserve new invitations,
responses, publications and delivery receipts already written to shared state.

## Public roster cleanup

Commit `201d5f6` hides declined and removed players on published Discord cards.
Only Confirmed and Waiting groups remain on the attendance card. Displayed
players determine its confirmation total; original attendance records remain
available to the organizer. The published signup card applies the same exclusion.

All 58 focused tests passed locally and in the Linux candidate, along with scoped
strict TypeScript and local ESLint. The Linux tests use
`FOREVER_RAIDS_NATIVE_ENABLED=false` for the existing website-button fixture;
native-control tests explicitly exercise both flag values. The first run with
production's native flag failed that legacy fixture. No production flag changed.

Only the raid worker moved to `roster-current-only-worker-20261206-r1`; web and
calendar retained their PIDs. Live readback verified both existing DJ message IDs
now exclude Bonkschmonk and retain Windfurrious, with 5/10 confirmed. Signup rows,
seat positions, event version and all invitation states, versions and terms were
unchanged. No attendance request was resent for this presentation change.
Private before/after evidence and rollback profiles are under
`.data/roster-current-only-20261206/` on the host. Runtime state and dependencies
retain the same links documented above.
