# Discord availability feedback — December 5, 2026

Investigated a report that Absent and Withdraw appeared to do nothing on the
December 11 morning Barrow Deeps signup. Read-only inspection found a completed
change from registered to absent, reflected in both the canonical record and the
live Discord post. The player appeared under Absent and was excluded from the
18 active signups. There was no later completed withdrawal for that player.

Absent intentionally preserves an unavailable response for the organizer;
Withdraw removes participation after confirmation. Neither opening an
availability review nor opening the withdrawal confirmation saves that change.
The distinction was too easy to miss in the private prompts.

## Change

- Availability reviews now say **Confirm Absent** or **Confirm Tentative** and
  immediately explain **Not saved yet**, naming the confirmation button.
- Saved Absent responses explain that the name remains under Absent for the
  leader, outside the active roster. They explain how to withdraw completely.
- Withdrawal review is titled **Confirm withdrawal** and explicitly says
  **Not withdrawn yet** until its confirmation button is used.

The patch changes response wording only. Membership and ownership checks,
confirmation requirements, draft revisions/expiry, signup updates, reserve
release and audit behavior are retained. No real signup was changed manually.

## Verification and release

Source commit: `6638402`.

- All 33 focused native UI and Discord-delivery tests passed locally.
- Scoped strict TypeScript, focused ESLint and diff checks passed.
- The two new regression cases passed on Linux against the patched production
  baseline, covering pending availability, saved absence and withdrawal review.
- Inspection confirmed the web and signup worker use the same database,
  continuation secret, bot identity and relevant native-signup settings. Their
  distinct complete environment files were retained without exposing values.

Only `wow-forever-raids` is moved to
`raid-availability-feedback-20261205-r1`. The deployment applies the two scoped
template hunks to the deployed worker's source version; it does not replace that
version with newer unrelated roster features from the development checkout.
The canonical native worker and service implementations remain identical to
the previous release. Fresh private prompts use the new wording; existing
private views can be reopened from My signup on the original raid post.

Private diagnostics, source hashes, Linux test output and rollback configuration
are retained under `.data/signup-withdraw-20261205/` on the server. They are
excluded from Git. The web application and calendar worker are not restarted.
Browser-only wording remains part of its next application build; this rollout
updates the Discord worker's private prompts.
