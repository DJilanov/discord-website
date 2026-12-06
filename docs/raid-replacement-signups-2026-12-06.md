# Replacement signups during attendance confirmation

## Behavior

Publishing attendance invitations no longer closes individual signups for an
otherwise open event. Players can register through the website or native
Discord controls until the configured signup deadline, including after a
selected player declines.

New applicants require leader selection: open admission creates `registered`
signups; approval and automatic admission create `pending` signups after roster
publication. Automatic admission does not silently fill a published roster.
Signing up does not overwrite a selected player or send an attendance invitation.
The leader selects a replacement and republishes invitations through the
existing confirmation workflow.

Selected players' character/role changes remain protected after publication.
They use attendance confirmation to confirm or decline, or contact the leader
for roster changes. Existing invitation identities, terms and replies are
preserved when other people apply. Final roster locking and signup deadlines
still close new registration. Bulk imports retain their existing publication
freeze, while individual recruitment stays available.

The website shows replacement signup guidance and the actual deadline. The
Discord card keeps Sign up enabled, and private Discord panels allow applicants
to confirm a signup while protecting selected players' published details.

## Source and release

Commit `44c79652d7ef1762ad3361802b1b22c595b80824` was pushed before activation.
The change is limited to the signup service, website participation controls,
Discord card/private panel rendering, and regression tests. No database schema,
permission, raid settings, roster assignments or notification policy changed.

- Web: `roster-replacement-signups-20261206-r1`.
- Worker: `roster-replacement-signups-worker-20261206-r1`.
- Build: `.next-replacement-signups-20261206-r1`.
- Previous web and worker profiles remain available for rollback.
- The calendar worker was not restarted or changed.

The candidates preserve the respective live sources and use their exact Prisma
and bridge dependency installations. Source hashes were checked against the
committed overlay. No dependency installation or generated client replacement
was needed. The web build used Webpack in a new output directory; previous
static chunks remain available for already-open tabs. PM2 activation verified
the new source paths, database health and worker status and saved rollback
definitions before changing only these two processes.

## Verification

- 53 focused unit/presentation tests passed.
- All 37 native PostgreSQL tests passed in the Linux candidate, including the
  complete decline → new applicant → leader selection → replacement invitation
  flow for automatic, approval and open admission. They verify that the deadline
  still closes signups, selected signup data remains protected, pending
  applications do not auto-seat, and published imports remain blocked.
- The signup-import integration suite passed after adding its missing roster
  confirmation migration to the isolated fixture setup.
- Scoped strict TypeScript and focused ESLint passed. The full Linux production
  build, including its typecheck, passed. Build verification found 455 valid
  static assets and 76 server entries; preview health, raid HTML and its nine
  script assets returned HTTP 200.
- The broader legacy API suite still has three failures: composition revision
  fixture expectations and two Discord publication-consent fixtures. All three
  were independently reproduced with unchanged production runtime source. They
  are not reported as passing or included in the replacement-flow test count.
- The initial local database run over SSH was stopped in favor of running the
  up-to-date suites beside the isolated Linux database. Its interrupted output
  is retained and is not counted as a pass. No tests used the production database.

Live readback for event `cmvvvpb12000l5o4styu9a0sl`, Discord thread
`1565939887604244533`, confirmed:

- Attendance roster remains published with nine selected players.
- All ten invitation IDs and their terms remain intact, as do the original
  signup identities.
- The actual Discord Sign up button is enabled, and the roster field advertises
  replacement applications rather than closed signups.
- The signup deadline remains **10 December 2026, 19:45 CET** (`18:45 UTC`).
- The public health endpoint and raid page return HTTP 200; no new web/worker
  exceptions appeared after activation.

No synthetic player was registered in the live raid, and no existing player was
selected, removed or messaged as a deployment test. A manual browser signup with
a real replacement player remains an operational acceptance check.

Private source hashes, build/test output, before/after invitation evidence,
activation receipts and rollback configurations are retained under
`.data/replacement-signups-20261206/` on the server, outside Git. Rollback must
restore the prior process profiles without restoring old database or delivery
state over subsequent registrations.
