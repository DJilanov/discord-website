# Class-reserved roster slots

A leader can reserve an empty roster position for a class and, optionally, a
combat role. In the roster builder, select **Reserve class** on an empty slot,
choose the class and role, then save. **Any role / spec** is the default. Existing
reservations can be edited, moved to another empty/unreserved position or removed.
Only the existing event organizer can change these requirements, while roster
selection is open. Assistants gain no new management permissions.

Reservations belong to a position, not a person. A matching selected player
fills the requirement; benching, withdrawal or removal reopens it. Occupied
reservations remain visible and editable without changing the player's attendance
answer. Changing a reservation cannot silently displace or change a selected
player. Class changes, party moves and locked-roster replacements must still
match the destination's requirement. Remove/change the requirement to allow
another class. Role caps and raid capacity continue to apply.

Everyone can see the required class and role. Empty reservations never count as
players or hold soft reserves. Other classes can still sign up: open/approval
admission keeps its normal waiting pool, and automatic admission benches an
unmatched applicant when only class-reserved places remain. Matching candidates
use reserved places first, unless a leader explicitly selects another party.
Signup by itself does not bypass leader selection in open/approval events.

The main Discord signup post and published roster card show outstanding class
needs and are edited by the existing worker. Matching occupied slots are omitted
from recruitment needs. A reservation change increments the event version for
refreshes and posting, but preserves loot policy, existing acknowledgements,
attendance replies and soft reserves. Weekly followup creation copies requirements
into the new run.

## Implementation and deployment

- `lib/raids/slot-requirements.ts`: schema, matching, free-seat selection and needs.
- `lib/raids/roster-layout.ts`: reserved positions survive compact party arrays,
  reorder operations and empty holes. Empty-slot controls use actual stored
  coordinates, including gaps that existed before a reservation was added.
- The existing raid service checks admission, imported signups, character edits,
  layout changes, settings changes and final roster locking. Locked replacements
  retain the explicit amendment workflow.
- `components/raids/slot-requirement-control.tsx`: accessible editor with class,
  role and destination, save/error/disabled/cancel states. The server validates
  the complete new requirement array under the existing event lock and version.
- Migration `042_raid_slot_requirements.sql` adds the JSON column with an empty
  default and database guards for mismatched occupied seats and capacity. Runtime
  accounts keep their existing table grants. Use the existing owner migration
  workflow, verify earlier checksums, and generate an isolated Prisma client
  before activating the website and raid worker together. Never regenerate a
  running release's shared client.

Checks cover ordinary/matching seats, optional roles, partial parties, all raid
sizes, duplicate positions, physical seat preservation, wrong-class edits,
concurrent claims, bench/removal, authorization and direct database guardrails.
The browser regression uses synthetic accounts and a local isolated database to
reserve a slot, reject a mismatch, select and bench a Shaman, remove the
reservation, and select another class. It sends no real Discord messages.

```sh
node_modules/.bin/tsx --test tests/raid-slot-requirements.test.ts tests/roster-layout.test.ts
DATABASE_URL=postgresql://postgres@127.0.0.1:55432/raid_slots_browser_20261207 node_modules/.bin/tsx --test tests/raid-native-db.integration.ts
DATABASE_URL=postgresql://postgres@127.0.0.1:55432/raid_slots_browser_20261207 node_modules/.bin/playwright test --config playwright.raids.config.ts --grep 'Leaders reserve class slots'
```
