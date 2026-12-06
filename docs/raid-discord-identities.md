# Discord names on raid signups

Authenticated raid pages show a Discord name below each character in party
slots, open signups, the bench, and other attendance lists. The name opens the
linked Discord account; its tooltip shows the unique username.

The signup's stored member relationship supplies the account ID. The page first
uses the nickname in the raid post's Discord server, then another configured
community server, then the global Discord display name or username. A person
who left both servers can still have a valid global profile. A missing profile
does not imply they left: the UI retains the saved name or a “Discord profile”
link without inventing a nickname.

`withRosterDiscordIdentities` runs only after the raid service authorizes access.
It loads accounts only for signups already included in that event view. Anonymous
pages and public sharing metadata do not receive these identities. This feature
does not change memberships, signups, account names, or roster positions.

`createDiscordProfileReader` validates Discord responses, verifies account IDs,
caches successful names for ten minutes, retries failed lookups after a minute,
and respects HTTP `Retry-After`. A roster uses at most four concurrent lookups
and a three-second total network deadline. Temporary failures keep a previously
cached or saved name. Credentials remain on the server. No database migration or
new dependency is needed.

Verification covers nickname precedence, global-profile fallback, caching,
rate-limit cooldown, account-ID mismatches, cancelled requests, and profile links
in party and waiting rows. The drag browser regression also checks the nickname
and exact account link before exercising moves, rollback, and reload persistence.
