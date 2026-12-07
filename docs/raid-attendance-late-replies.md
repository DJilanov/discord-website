# Attendance controls and late replies

The requested reply deadline is a planning target. Selected players can still confirm afterwards, including invitations marked `expired` (no response yet). The website and Discord confirmation button stay available until the scheduled raid end. Removed players, cancelled/finished raids, inactive accounts, lost membership, changed offers and old invitation versions remain protected.

Organizer player cards show a labeled **Bench** button and, for published pending invitations, **Confirm manually**. Manual confirmation asks how availability was checked and uses the existing authorized, audited endpoint; it does not pretend the player replied. Confirmed/manual/declined/revoked/changed offers do not show the manual action. Benching uses the existing roster mutation and its version check. Locked rosters retain the amendment workflow.

The existing worker updates public roster messages and private invitation status after these actions. Existing delivered overdue invitations can be queued once as `update` notifications to re-enable their original Discord buttons; this edits their existing messages. Never resend uncertain invitations or change a player's actual answer during this repair.

Verification: the native PostgreSQL suite covers an expired invitation confirmed after its requested time and rejection after raid end. Unit tests cover Discord button availability. Playwright covers the organizer's mobile manual-confirmation dialog, required reason, request payload and bench action, plus repeated drag/reload/conflict behavior. Browser manual API responses use synthetic fixtures; the existing database suite verifies actual authorization and persisted manual replies.
