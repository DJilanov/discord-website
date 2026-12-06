# Raid player cards

Party cards use a compact portrait, a full-width identity area, and a separate
footer for class/spec editing, the group selector, and bench controls. Drag
handles sit at the top right. Discord names truncate with a tooltip while the
character name stays readable. Bench and waiting cards use the same identity
and footer layout, so their controls cannot squeeze the name column.

The authenticated Playwright roster regression checks 1440, 768, and 390 pixel
widths, verifies the identity has enough space and the controls sit below it,
and checks a mobile bench card. It then exercises repeated drags, reordering,
Escape cancellation, failed-save recovery, and reload persistence.

```sh
node_modules/.bin/playwright test --config playwright.raids.config.ts --grep 'Repeated roster drags'
```

Use the isolated raid browser database. Screenshots are generated under
`artifacts/roster-cards-desktop.png`, `artifacts/roster-cards-mobile.png`, and
`artifacts/roster-cards-bench-mobile.png`. The release review also keeps the
previous design under `.data/raid-player-cards-20261207/` for comparison.
