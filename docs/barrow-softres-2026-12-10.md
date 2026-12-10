# Barrow Deeps SoftRes and player awards

Status: implemented and verified; included in the combined Forever SoftRes release.
See [the combined release record](forever-raid-softres-2026-12-10.md).

## Loot source

The first catalog has 21 source-reported items from Wowhead's December 10
Barrow Deeps rewards table, with local icons and explicit partial-coverage
notices. See [the catalog notes](../content/raid-catalogs/forever/README.md) for
source provenance, missing encounters, exclusions and the offline refresh
command. Published releases remain immutable and existing events are upgraded
through the normal organizer settings action.

The import contract now accepts nested Wowhead guide paths while retaining
edition/host restrictions and rejecting encoded paths, dot segments, credentials,
queries, fragments and unsafe icon names. Icon/quality facts can be imported
without inventing tooltip or item-category metadata. Legacy catalog payloads
keep their existing identity.

## Allowances

New raid forms default to Tank 3, Healer 3, DPS 2 and Leader 3 SR. Leaders can
edit all four values. An organizer's own signup uses the leader allowance;
another player can receive it through **SR awards → Use leader allowance**.
The higher role/leader base applies, so leadership does not stack twice with
tank or healer status. Existing events keep their saved values until edited.

On a player's roster card, the organizer can grant **Consuming (+1 SR)**,
additional bonus SR with a reason, or leader eligibility. Consumables are an
explicit organizer award, or the leader can opt into automatically granting the
bonus to everyone in event settings. Automatic and manual consuming never
stack. The
allowance is calculated from this raid's policy and this player's awards in
the website, Discord selection flow, canonical save validation and exports.
An agreed MS loot-role exception retains the existing quota-by-loot-role rule.

Awards belong to one player's signup in one event. They do not rewrite a saved
character, another player or another raid. The organizer action checks event
version, audience, active membership, participating status, open reserves and
the final lock. Reducing an allowance below saved SR requires the player to
reduce their choices, or explicit organizer consent to clear those choices.
Hard reserves, class restrictions and duplicate rules remain enforced.

Personal bonus updates preserve existing attendance confirmations: offers
display the effective allowance while their attendance hash retains the base
role policy. Historical offers without the new optional base field retain the
same hash. Global loot-policy or assigned-role changes still require a fresh
reply. Locked snapshots retain the applicable awards and effective allowance;
awards cannot be changed after lock.

## Storage and operations

Migration `045_raid_reserve_awards` adds nullable signup-local award data and
extends the existing validated role-limit JSON with an optional leader limit.
Legacy rows remain null. Existing role-number, key, integer and matching-maximum
constraints are retained. The migration does not rewrite signups or replies.

The new Prisma client is generated in an isolated dependency installation.
The active installation is not modified during staging. Website and worker
must be released together before publishing the new catalog or enabling leader
limits. Preserve both durable-state links and the prior process profiles.
After new four-role policies or awards have been saved, use a compatible forward
fix; an older runtime's strict policy parser cannot read the leader key. Do not
erase published policies, awards or replies to force an older runtime to start.

The live preflight found six upcoming Barrow Deeps runs with SR disabled and
no catalog. Four already had published rosters. Enabling the catalog is an
audited rule change and requires those players to review updated raid terms.
No consumables award or named tank hard reserve is invented during activation.

## Verification

- 68 focused unit tests passed for raid contracts, editions, loot policy, catalog
  parsing, player awards, Discord controls and attendance terms.
- 46 native Discord database checks and 15 canonical raid database checks passed
  against an isolated PostgreSQL instance. The award case covers authorization,
  stale versions, quota enforcement, native SR saving, unchanged character data,
  preserved confirmations when bonuses are granted/removed, explicit clearing,
  deadlines and immutable locked snapshots.
- The Playwright Barrow SoftRes flow passed at desktop and mobile widths,
  including accessibility checks, all 21 local icons, saving/reopening the award
  editor and saving an item reserve. The 360- and 1440-pixel screenshots were
  visually reviewed.
- Scoped ESLint, strict TypeScript and `git diff --check` passed. The ordinary
  local `tsc --noEmit --incremental false` also includes archived source under
  `artifacts/` and fails on those existing dependency/type errors and missing
  standalone bridge dependencies; the focused check includes the project's
  auth type augmentations and all changed TypeScript files.
- The isolated production candidate passed `next build --webpack`, including
  its complete application type check. Webpack accommodates the deployment's
  shared `.data` symlink; no type checks were disabled.

Live activation must explicitly publish the partial catalog and select it for
the intended events. Four preflight events already have published rosters;
changing their base loot policy invalidates those terms and requires fresh
confirmation. Individual consuming/extra awards do not reset attendance.
The release manifest and private test logs are in
`.data/barrow-loot-20261210/`; unrelated work is outside this release.
