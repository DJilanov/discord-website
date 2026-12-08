# Preferred and off-spec raid signups

Each player has one event signup and one active raid place. The preferred build
is a specialization/role pair, followed by up to eight distinct alternatives for
the same character class. Feral tank and Feral DPS are different choices. Adding
an off-spec declares that the player can bring the necessary gear and consumables;
this is a player declaration, not an equipment check. Offering a build does not
select the player or guarantee a place.

The website's **I can also play…** section adds/removes alternatives and can
remember the choices for that character. In Discord, **MS / OS choices** opens a
private multi-select; **Back to signup → Confirm signup** saves it. Saving draft
choices alone does not join the event. Remembered choices are reused on future
signups. A raid assignment never changes the character's saved preferred spec. Updating
alternatives while retaining the same preference and offered assigned build keeps
the selected place, raid role and soft reserves.
Quick-signup invitations retain their advertised last-played role and can reuse
remembered alternatives without carrying a previous event's loot exception.

Organizers can filter waiting/benched players by any offered role. **Select role**
or **Role / loot** opens the assignment editor; suggestions can preselect a suitable
off-spec. Discord's Manage roster panel also allows an offered build to be selected.
The server changes spec, role, position and loot agreement atomically under the
existing event lock and revision check. Capacity, the DPS limit, tank/healer advisories
and class/role-reserved positions apply to the assigned build. Only that build
contributes to party buffs and role totals. Suggestions show each person once.
Reserve groups retain build choices; substitutes still do not count as active seats.

## Loot and confirmation

MS loot follows the assigned raid spec. The leader can select another offered
build for loot, with a required recorded reason. The agreement is visible on the
player card, Discord signup, attendance offer and loot export. Soft-reserve quotas
follow the agreed loot role. A change to effective MS loot spec requires explicit
confirmation before existing soft reserves are cleared; changing only the reason
or offered alternatives does not clear them. The player cannot silently erase a
leader's existing loot agreement by removing its build from their choices.

Changing a published assignment or loot agreement refreshes only that player's
attendance invitation. The new terms show the actual assigned spec and MS loot
spec; the old revision cannot confirm the new assignment. Other players' replies
remain unchanged. Existing manual-confirmation controls remain explicitly labelled
as leader confirmations. Locked rosters retain the amendment workflow, including
an offered replacement build, verified availability and an immutable original
snapshot. Flexible loot exports carry the assigned, preferred and agreed loot
builds; historical exports are never rewritten.

## Data and rollout

Migration `044_raid_flexible_builds.sql` adds nullable JSON columns for character
preferences, signup build options and event-local loot overrides. Legacy signups
remain single-build signups. Primary-only signup metadata does not change legacy
attendance terms or require an export version bump. Events with flexible selected
players or loot exceptions use the v3 loot export. No database backfill guesses
any player's off-spec or changes live assignments.

The shared schema and pure helpers are in `lib/raids/signup-builds.ts`; mutations
stay in the raid service and the existing locked-amendment service. Renderer
components handle player choices, the assignment dialog and summaries. Native
Discord draft handling uses the same contracts; only its off-spec selector accepts
multiple values. Advanced loot exceptions and explicit soft-reserve clearing use
the website assignment dialog linked from Discord.

Apply the additive migration through the existing database-owner workflow after
verifying all prior migration checksums. Generate a separate Prisma client for
the candidate release and activate the website and raid worker together. The
calendar only projects actual assigned counts and needs no schema-specific change.
Existing runtime table privileges remain sufficient. Validate with synthetic
accounts in an isolated PostgreSQL instance; never test by changing real rosters.
