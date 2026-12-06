# Schedule the next run after a clear

After the organizer publishes a **full clear** from **Finish raid**, the page
opens **Run it again next week?**. The organizer can change the title and date,
then explicitly choose **Post raid & invite roster**. **Not now** postpones this
step. This is available for approved community raids in the configured KFC
Forever raid forum; it does not finish a raid or assert a clear on its own.

The default is the same local time one calendar week later, including daylight
saving changes. Duration, leaders, assistant, admission, capacity, role limits,
description and loot rules are copied. The old event and roster stay intact.
Only one followup can be created per completed event. Edit that new event to
change its date; repeating the request resumes the saved operation.

## Publishing and invitations

The raid worker creates a new thread in **Upcoming raids**, verifies its guild,
forum, bot ownership and posting permissions, and binds the authoritative signup
record to that thread's starter message. The existing post publisher and forum
ordering worker then maintain it like other raids. Invitations wait for an
approved, bound signup post. An edit made during publication requires reviewing
the new event's approval before invitations proceed.

Invitations go to active accounts selected on the previous roster, excluding
declined/revoked attendance invitations. They respect the saved private-message
preference. Bench and unselected players are not automatically invited. Each DM
shows the new raid and offers **Join with this character**, **No thanks** and
the raid link. Accepting registers the previous character/role; the leader still
selects the final roster under the new event's admission rules. Existing website
signups retain their chosen character and role. Dismissing an invitation does
not withdraw a signup made separately.

Quick signup requires the original DM, matching recipient, current server
membership, an active account, open signups and unchanged offered terms. An
edited raid directs the player to review the current post. Copied buttons,
foreign accounts and guild-channel interactions cannot use a private invitation.

## Recovery

Migration `041_raid_followups.sql` adds the operation and invitation ledgers.
The website writes the operation, input and eligible roster before network work.
The raid service's existing request key prevents duplicate event creation. An
interrupted first request can be resumed from the completed raid page.

The worker claims publication and delivery jobs with leases. It saves send intent
before creating a forum post or DM and stores Discord's receipt afterwards.
After a lost forum response it checks bot-owned active/recently archived threads
with the exact title and event link. After a lost DM response it checks the saved
nonce. It does not blindly repeat an uncertain send. A post renamed/deleted by a
moderator, duplicate matches or a post beyond the archived recovery window can
need operator review. The UI distinguishes pending, blocked and uncertain work.

**Retry publication & failed invitations** retries definite publishing failures
and blocked/failed pending DMs. It preserves opt-outs, completed replies and
uncertain deliveries. Check Discord permissions or the member's privacy settings
before retrying. Unknown outcomes are reconciled automatically without creating
another post or DM. No tokens or authentication links are placed in invite URLs.

Deploy the website and `raids:discord:worker` together after generating an
isolated Prisma client and applying the migration. Keep existing session secrets
and shared data. Database changes are additive; rollback code without restoring
an older database over newly saved operations.

On production, run migrations as the existing database owner, verify all earlier
migration checksums, and record `041_raid_followups` in `ForeverMigration` in the
same transaction. The normal website account intentionally cannot create foreign
keys against owner-managed raid tables. Keep ownership consistent and grant only
`SELECT`, `INSERT` and `UPDATE` on the two new tables to the existing web/raid
worker role, as listed in `deploy/raids-grants.sql`. Do not give the runtime
account migration-owner or superuser privileges.

## Verification

- `tsx --test tests/raid-followup.test.ts`: dates/DST, copied settings, offered
  terms and malformed/private interaction contracts.
- `DATABASE_URL=postgresql://postgres@127.0.0.1:55432/roster_drag_browser_20261206 tsx --test tests/raid-followup-db.integration.ts`:
  isolated PostgreSQL schemas, real service/worker logic and fake Discord HTTP;
  covers concurrent creation/publication, forum receipts, one-click signup,
  duplicate clicks, permissions, delivery recovery, opt-outs and closed events.
- `playwright test --config playwright.raids.config.ts --grep "Finishing a raid offers"`:
  Finish -> preview -> publish -> next-week prompt -> date/title/consent ->
  status -> next raid, including mobile layout and load-error recovery. External
  result/followup calls are mocked; this does not post a live raid or send DMs.
- The existing native interaction and raid-result database suites cover shared
  queue and finishing behavior. Test database scripts reject nonlocal databases
  and ports other than `55432`.

Run the integration tests beside their isolated database. Sending every short
transaction through a remote SSH tunnel can exceed acknowledgement deadlines;
that is not a representative worker deployment.
