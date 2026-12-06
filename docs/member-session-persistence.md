# Persistent Discord member login

## Behavior

Member login lasts for 30 days after its latest successful renewal. The cookie
survives a normal browser restart. Opening an authenticated Events or Characters
page renews it; a visible page renews it at most once every 15 minutes. Returning
to a visible tab also checks whether renewal is due.

An expired session requires one fresh Discord sign-in. Existing, still-valid
eight-hour sessions upgrade on their next renewal. Staff credentials sessions
retain their separate eight-hour policy.

## Cause and implementation

Previously, member JWTs expired after eight hours. Normal page requests read
authentication in Server Components, which cannot forward Auth.js's renewed
`Set-Cookie` headers to the browser. Regular browsing therefore did not extend
the login.

- `lib/member-session-policy.ts` owns the member lifetime and renewal interval.
- `lib/member-auth-options.ts` applies the lifetime to the JWT and persistent
  session cookie.
- `components/member-session-controls.tsx` requests the existing session endpoint
  from the browser, allowing its response to renew the cookie. The raid-pilot
  layout mounts it for signed-in members.
- Requests time out after ten seconds. Offline and temporary server failures
  retry after a minute without starting OAuth or deleting the existing session.
  Hidden tabs do not poll. Logout aborts pending requests and stops renewal.

Production cookies remain `Secure`, `HttpOnly`, and `SameSite=Lax`. Provider
access and refresh tokens are not stored in the member JWT or browser storage.
Account disabling, session-version revocation, guild membership validation,
OAuth state, PKCE, and CSRF validation retain their existing behavior.

## Verification

Focused authentication checks:

```sh
node_modules/.bin/tsx --test tests/member-auth.test.ts tests/member-auth-http.test.ts tests/member-auth-errors.test.ts
```

These exercise the actual Auth.js OAuth callback and verify HTTP/HTTPS cookie
attributes, a return after nine hours, idle expiry, migration of an existing
eight-hour token, logout, and existing security checks.

The browser regression is `tests/e2e/session-persistence.spec.ts`, included in
`playwright.raids.config.ts`. Use the existing guarded, disposable raid E2E
database setup; never use a production database. The Discord transport fixture
only accepts the synthetic credentials and localhost environment in that
configuration.

```sh
node_modules/.bin/playwright test --config playwright.raids.config.ts session-persistence.spec.ts
```

The test completes a real local OAuth callback against the synthetic Discord
transport, closes Chrome, reopens the same disk profile without injecting
cookies, checks renewal and an HTTP 503/recovery, then signs out and restarts
Chrome again to verify logout persists. Its server must use a disposable,
migrated database. An isolated HTTPS production-build preview additionally
validated the production cookie prefix and browser persistence.

## Release and rollback

This change needs only a website deployment. No database migration, secret
rotation, raid-worker restart, or calendar-worker restart is needed.

The `member-session-web-20261206-r1` candidate uses the existing runtime
dependencies, production environment link, and durable data directory. Build
and activation receipts are kept outside source control under
`/home/wow-forever-discord/.data/member-session-20261206/`. The activation script
preserves the previous website process definition and verifies other services
keep their existing process IDs.

Rollback uses the saved `rollback-wow-forever-discord.json` PM2 definition from
that directory, followed by the health check and `pm2 save`. Do not restore the
database: this release does not change it.
