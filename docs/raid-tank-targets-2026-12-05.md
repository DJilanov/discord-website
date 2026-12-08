# Advisory tank targets — December 5, 2026

The organizer's checkmark could reject a third tank when the configured tank
count was two. Its error appeared above the roster, outside the user's current
view. Tank counts now describe the intended composition rather than a hard
admission limit.

- Organizers can select additional tanks while the event has free seats.
- The roster displays a gold warning when selected tanks exceed the target.
- Creation and editing label the setting **Tank target**. Lowering it does not
  require benching tanks or increasing another role's limit.
- The shared seat policy also covers automatic admission and accepted signup
  updates. Overall capacity, healer limits and DPS limits remain enforced.
- Checkmark, bench and party-layout errors appear inside the roster section and
  scroll into view. Their underlying authorization, version checks and
  transactions are unchanged.

No real signup was changed by the investigation or release. Read-only inspection
after deployment found Crusty Mouth already selected in the reported raid, with
10 selected players out of 10.

## December 8: healer targets

The same advisory behavior now applies to healers. Leaders can select a third
healer when the target is two, provided the event has space. The website labels
the setting **Healer target** and shows an excess-healer warning. Automatic
admission, signup updates, event edits and locked-roster replacements use this
policy consistently. Total capacity, DPS limits, class/role reservations and
attendance confirmation remain enforced. No player is automatically selected by
the release.

## Verification

Source commit: `b0145f58738bd24558268e5b581fc142688a1b8f`.

- All 17 focused policy, roster-rendering and party-layout tests passed locally
  and against the patched Linux production baseline.
- The focused PostgreSQL regression passed in a disposable database. It selects
  three tanks against a target of one, lowers that target to zero without
  removing selected tanks, and rejects a fourth player at total capacity.
- A Chrome regression passed through the real application and database: the
  third-tank checkmark saves, the warning renders at 1440px and 390px without
  horizontal overflow, and an injected 409 remains visible in the roster without
  changing the saved signup.
- Scoped strict TypeScript and ESLint passed. The production webpack build
  passed, including its TypeScript check.
- The broader legacy PostgreSQL suite was also attempted, but was not qualified
  as passing. Its existing party-layout snapshot assertion pins
  `forever-preview-2026.09.15`, whereas the current composition rules use
  `forever-2026-10-30.v1`. That assertion and those rules were not changed here.
  The tank regression was then run separately with the other nested cases
  excluded.

## Release

The web release is `roster-tank-targets-20261205-r1`; the signup worker release is
`roster-tank-targets-worker-20261205-r1`. These apply the scoped runtime changes
to the previously deployed compatible sources rather than introducing unrelated
development-only roster features or database migrations. Both retain the earlier
Absent/Withdraw wording correction.

The build uses webpack because Turbopack's workspace boundary rejects the
existing shared dependency symlink. The separate Discord bridge dependencies
were linked from their existing installation for the build's TypeScript check;
no dependency installation or Prisma generation was performed. Old immutable
client chunks remain available for browser tabs open during the switch.

The distinct existing web and worker environment/data locations were retained.
Only the web and signup worker were restarted; the calendar worker was unchanged.
Private source manifests, rollback profiles and verification reports are under
`.data/tank-targets-20261205/` on the server, excluded from Git.

After activation, local and public health/raid URLs returned HTTP 200, all nine
script assets referenced by the public raid response loaded successfully, and
both PM2 processes were online with zero restarts and no fresh error output.
The temporary canary, SSH tunnel and disposable PostgreSQL cluster were stopped,
and the disposable database files were removed.
