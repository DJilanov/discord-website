# Raid roster drag-and-drop

## Crash and correction

Dragging onto a player in another party allowed dnd-kit's default optimistic
sorting to move the actual row between list elements. React still considered
that row a child of its original party. The drop handler also treated the
library's updated source-equals-target result as a no-op, leaving the visual
move unsaved. A subsequent roster update could throw `NotFoundError` from
`removeChild` and display “Event planner unavailable”.

`EventRoster` prevents the library's DOM-only sort in `onDragOver`. React owns
row placement, and a valid drop updates the local layout and sends the existing
versioned save request. Cancelled, invalid, and over-capacity drops do not move
rows behind React's back. Same-party moves preserve the destination index before
removing the source, so dragging downward reaches the intended slot.

`RaidDetail` also keeps controls busy through the route refresh after a successful
mutation. Previously they could unlock after the save response but before the
new event version arrived, allowing the next move to submit an old version.
Server-side version, capacity, and authorization checks remain in place.

The optimistic-sort opt-out follows the installed library's supported API:
[dnd-kit state management](https://dndkit.com/react/guides/sortable-state-management/).
No dependency or schema changes are required.

## Regression checks

The raid browser suite includes “Repeated roster drags between populated parties
save without crashing React”. It uses the real page, pointer events, API, and a
disposable database. It covers populated-party drops followed by another move,
repeated cross-party moves, reordering in both directions, Escape cancellation,
a failed save and retry, and persistence after reload. It checks for uncaught
browser errors and the React DOM errors captured by the error boundary.

Use the existing isolated raid E2E setup (localhost database on port 55432):

```sh
node_modules/.bin/playwright test --config playwright.raids.config.ts --grep 'Repeated roster drags|TBC raid selection loads loot.*\(automatic\)'
```

The second case retains coverage for dragging into an empty party and moving
back with the group selector in TBC. Do not run these fixtures against a live
database. The production raid is inspected read-only; tests do not alter its
players or roster positions.

Build, test, source-hash, and deployment receipts for this correction are stored
outside source control in `.data/roster-drag-20261206/` locally and under
`/home/wow-forever-discord/.data/roster-drag-20261206/` on the server. Deployment
changes only the website and retains the prior PM2 process definition for
rollback; raid and calendar workers need no restart.
