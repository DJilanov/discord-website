# Published-roster Absent controls

Status: deployed and verified on December 10, 2026.

## Report and immediate recovery

Icevice reported that they could not mark themselves absent in the December 11
morning Barrow Deeps thread, `1565939837372989495`. The selected signup was
**Kiya Icevice, Protection Paladin, tank**, in event
`cmvvvp1ti000i5o4so5rn2o81`.

At the owner's request, an event-row-locked operation marked that signup absent,
released its seat and reserves, and recorded an organizer action. Other signups
were verified unchanged. The existing attendance invitation was revoked through
normal reconciliation; no player reply was fabricated. The same public roster
message (`1579170280176099429`) and signup card were read back without Icevice.
The run had nine selected players after removal. No replacement was selected.

Private before/after and Discord delivery receipts are retained under
`.data/icevice-absence-20261210/` locally and on the server.

## Cause and correction

The public **Absent** button opened the ordinary signup form. A selected player
in a published roster cannot edit that form: its confirmation button is disabled,
and the canonical signup service also rejects edits. Published participation is
managed by the separate attendance-confirmation workflow. The defect was the
route into the disabled form, rather than a failure to persist a valid decline.
No retained native work request was found for this player's reported attempt;
the routing defect was independently reproduced in the integration test.

`lib/raids/native-worker.ts` now routes a selected player's **Absent** action to
their private attendance controls, from either the original public card or an
existing private draft. The player chooses **Decline** or **I can no longer
attend** and submits a reason privately to the leader. Opening the controls does
not change participation. The existing reply path records the decline and
updates the roster. After final lock, that path preserves the immutable export
and leaves replacement amendments to the organizer.

If the worker has not yet prepared a newly selected replacement's invitation,
the private panel explains the delay and provides the existing **Withdraw**
flow. Character/role editing, membership checks, source validation, reply
ownership, signup deadlines and locked-export protection retain their existing
rules. No new endpoint, dependency, schema or configuration is required.

## Verification

- The new regression failed against the unchanged live worker source because
  the private panel contained no working attendance-decline control.
- All 45 native PostgreSQL checks passed with the correction. New coverage
  exercises public and existing private controls, pending and confirmed replies,
  closed signups, locked rosters, explicit reason submission, unchanged snapshots
  and withdrawal before an invitation is available.
- All 53 focused native, attendance, confirmation and roster-announcement unit
  tests passed. Focused ESLint, scoped strict TypeScript and `git diff --check`
  passed.
- One initial test fixture tried to change an append-only publication deadline
  and was correctly rejected by the database. The fixture was corrected to
  close the mutable signup deadline; no integrity protection was disabled.

## Release

Runtime source commit `9a6c048` was pushed before activation. Only
`wow-forever-raids` moved to
`/home/wow-forever-discord-source-releases/raid-absence-worker-20261210-r1`, using
the previous worker's exact dependencies and durable state. The website and all
unrelated process PIDs were preserved; no Next build or database migration was
needed.

Live verification confirmed the pushed worker source hash, an online worker
without restarts or new error output, website health HTTP 200, and the affected
signup page in Chrome with no JavaScript errors or failed responses. The
task-specific isolated PostgreSQL cluster was stopped and removed. The prior
worker source and private PM2 rollback profile remain available.

The decline interaction was verified with synthetic members and Discord
transport in the isolated database. No real player response was fabricated to
exercise the deployed controls.
