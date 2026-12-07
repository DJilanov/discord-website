# Roster removal and reserve groups

While roster selection is open, organizers can use **Remove** on a selected or
benched player. The confirmation explains that the player returns to **Signed up**
(open admission) or **Awaiting approval** (other admission modes). Their character,
rules acknowledgement and soft reserves are retained. The freed position retains
any class reservation. Existing Discord delivery updates the published roster and
revokes obsolete attendance invitations. Removing a player never records an
absence or decline on their behalf. Locked rosters retain the amendment workflow.

**Bench** remains a separate action and is also available on waiting applicants.
Under **Reserve groups**, the organizer can create up to 20 groups of at most
five benched players, add ungrouped substitutes, move them between groups, or
return them to the ungrouped bench. Deleting a group keeps its players benched.
Reserve groups persist across page reloads, are visible to permitted event
members, and never increase raid capacity or count as selected/confirmed seats.
Selecting a substitute for the main roster uses the existing **Add to roster**
control on their reserve or bench card; admission still checks capacity, role limits and
class requirements. Their reserve assignment is removed automatically.

Migration `043_raid_reserve_groups.sql` adds the event JSON column, validates
distinct same-event benched members and five-player limits, and cleans group
membership when a signup leaves the bench or is deleted. Empty groups remain.
Apply through the existing database-owner migration process, verify earlier
migration checksums, and generate an isolated Prisma client before activating
the website and raid worker. Existing table privileges are sufficient. Weekly
followups start with no reserve groups or assignments; players must sign up for
the new event normally. No new attendance requests are sent for reserve grouping.

Regression coverage includes permissions and stale revisions, all admission
modes, preserved character/loot data, revoked invitations, automatic promotion
cleanup, database guardrails, reload persistence, mobile layout, dialog cancel
and retry errors, and separate active/bench counts.
