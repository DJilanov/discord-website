import "../../scripts/env";
import {
  test,
  expect,
  type BrowserContext,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { encode } from "next-auth/jwt";
import { mkdir, readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { z } from "zod";
import { Pool } from "pg";
import { db } from "../../lib/db";
import { stageCatalog, reviewCatalog } from "../../lib/raids/catalog-store";
import {
  raidCatalogFixture,
  tbcRaidCatalogFixture,
} from "../fixtures/raid-catalog";
import { jsonChecksum } from "../../lib/raids/json";
import { pages } from "../../content/pages";
import { adminSections } from "../../lib/admin-nav";
import {
  classes,
  specializationsByClass,
} from "../../lib/raids/specializations";
import { eventTypes, eventTypeDefinitions } from "../../lib/raids/event-types";
import { raidHelperFixture } from "../fixtures/raid-helper";
import { raidService } from "../../lib/raids/service";
import { toolGroupCreatePath } from "../../lib/tool-group-draft";
import { nextWeeklyRaidStart } from "../../lib/raids/time";
import { resolveStart } from "../../lib/raids/policy";
import { followupRequestSchema, type FollowupView } from "../../lib/raids/followup-contracts";
import type { ResultView } from "../../lib/raids/results-contracts";

test("tool plan prefill keeps native event creation and administrator-only channel choices", async ({
  page,
  context,
}) => {
  await signIn(context, 1);
  await page.goto(
    toolGroupCreatePath({
      version: 1,
      kind: "leveling",
      label: "Orc leveling",
      sourceUrl:
        "https://kfcguild.online/tools/forever/leveling/routes/horde-orc?plan=premade",
      faction: "Horde",
      capacity: 5,
    }),
  );
  await expect(
    page.getByRole("heading", { name: "Create event", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Event type", exact: true }),
  ).toHaveValue("questing");
  await expect(
    page.getByRole("textbox", { name: "Title", exact: true }),
  ).toHaveValue("Orc leveling group");
  await expect(
    page.getByRole("combobox", { name: "Faction", exact: true }),
  ).toHaveValue("Horde");
  await expect(page.getByRole("combobox", { name: "Admission", exact: true })).toHaveValue("open");
  await expect(
    page.getByRole("textbox", { name: "Details", exact: true }),
  ).toHaveValue(/Our planning reference:/);
  await expect(
    page.getByRole("combobox", { name: "Discord channel", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Open source plan", exact: true }),
  ).toHaveAttribute(
    "href",
    "https://kfcguild.online/tools/forever/leveling/routes/horde-orc?plan=premade",
  );
  await expect(
    page.getByRole("combobox", { name: "Game edition", exact: true }),
  ).toBeDisabled();
  await page.getByRole("link", { name: "Start blank", exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Game edition", exact: true }),
  ).toBeEnabled();
  await page.goto(
    toolGroupCreatePath({
      version: 1,
      kind: "leveling",
      label: "Hall of Thanes",
      sourceUrl:
        "https://kfcguild.online/tools/forever/leveling/routes/alliance-human/dungeons/thanes?chapter=chapter-126-14-16-darkshore&plan=alternative",
      faction: "Alliance",
      capacity: 3,
    }),
  );
  await expect(
    page.getByRole("combobox", { name: "Event type", exact: true }),
  ).toHaveValue("dungeon");
  await expect(
    page.getByRole("combobox", { name: "Faction", exact: true }),
  ).toHaveValue("Alliance");
  await expect(
    page.getByRole("link", { name: "Open source plan", exact: true }),
  ).toHaveAttribute(
    "href",
    /chapter=chapter-126-14-16-darkshore&plan=alternative$/,
  );
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 960 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth + 1,
      ),
    ).toBe(false);
  }
});

test("public event previews and calendar downloads exclude private and unapproved sessions", async ({
  page,
  request,
}) => {
  test.skip(
    process.env.FOREVER_RAIDS_E2E_DISCORD !== "true",
    "Uses only the synthetic Discord destination configuration",
  );
  const startsAt = new Date(Date.now() + 86400000);
  const event = await db.foreverRaidEvent.create({
    data: {
      requestKey: randomUUID(),
      requestHash: "a".repeat(64),
      organizerId: memberIds[0],
      audience: discordIds,
      title: "Public group planning browser fixture",
      eventType: "questing",
      game: "forever",
      raidName: "Northshire",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
      description: "A synthetic local group plan for preview verification.",
      startsAt,
      endsAt: new Date(startsAt.getTime() + 7200000),
      signupClosesAt: startsAt,
      reservesCloseAt: startsAt,
      capacity: 5,
      roleCaps: { tank: 1, healer: 1, damage: 3 },
      admission: "open",
      reserveLimit: 0,
      allowDuplicates: false,
      hardReserves: [],
      discordPost: {
        create: {
          guildId: "1554316932948172940",
          channelId: "1556000000000000071",
          origin,
          visibility: "community",
          confirmedAt: new Date(),
          approvedAt: new Date(),
          approvedBy: discordIds[0],
          messageId: "1556000000000000098",
          status: "sent",
          desiredVersion: 1,
          deliveredVersion: 1,
        },
      },
    },
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 960 });
    expect((await page.goto(`/events/${event.id}`))?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { name: event.title, exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Sign up with Discord", exact: true }),
    ).toHaveAttribute("href", `/raids/${event.id}`);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      `https://www.wowforeverdiscord.online/events/${event.id}`,
    );
    await expect(
      page.locator('meta[property="og:image"]').first(),
    ).toHaveAttribute("content", /\/images\/raids\/events\/questing.webp$/);
    await expect(page.locator(".public-event-artwork")).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await mkdir("artifacts/ecosystem-growth-20261022", { recursive: true });
    await page.screenshot({
      path: `artifacts/ecosystem-growth-20261022/event-${width}.png`,
      fullPage: true,
    });
  }
  const calendar = await request.get(`/events/${event.id}/calendar`);
  expect(calendar.status()).toBe(200);
  expect(calendar.headers()["content-type"]).toContain("text/calendar");
  expect(calendar.headers()["cache-control"]).toBe("private, no-store");
  expect(await calendar.text()).not.toContain("ATTENDEE:");
  await db.foreverRaidDiscordPost.update({
    where: { eventId: event.id },
    data: { visibility: "private" },
  });
  const privatePage = await request.get(`/events/${event.id}`);
  expect(privatePage.status()).toBe(404);
  expect(await privatePage.text()).not.toContain(event.title);
  expect((await request.get(`/events/${event.id}/calendar`)).status()).toBe(
    404,
  );
  await db.foreverRaidDiscordPost.update({
    where: { eventId: event.id },
    data: { visibility: "community", approvedAt: null, approvedBy: null },
  });
  expect((await request.get(`/events/${event.id}`)).status()).toBe(404);
  expect(errors).toEqual([]);
});

const origin = "http://127.0.0.1:19306",
  discordIds = [
    "1556000000000000061",
    "1556000000000000062",
    "1556000000000000064",
  ];
let catalogId: string;
let staffId: string, staffVersion: string;
const memberIds: string[] = [];
test.beforeEach(async () => {
  // Each browser case owns its rate-limit counters; the production limit stays intact.
  await db.foreverRateLimit.deleteMany({
    where: {
      key: {
        in: memberIds.flatMap((id) => [
          `raids:create:${id}`,
          `raids:channels:${id}`,
        ]),
      },
    },
  });
});
async function signIn(context: BrowserContext, index = 0): Promise<void> {
  const name = "forever-member.session-token";
  await context.addCookies([
    {
      name,
      value: await encode({
        secret: process.env.COMMUNITY_AUTH_SECRET!,
        salt: name,
        token: { sub: memberIds[index], memberVersion: 1 },
        maxAge: 3600,
      }),
      url: origin,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}
async function signInStaff(
  context: BrowserContext,
  id = staffId,
  version = staffVersion,
): Promise<void> {
  const name = "authjs.session-token";
  await context.addCookies([
    {
      name,
      value: await encode({
        secret: process.env.AUTH_SECRET!,
        salt: name,
        token: { sub: id, userVersion: version },
        maxAge: 3600,
      }),
      url: origin,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}
async function chooseArtwork(
  page: Page,
  group: string,
  value: string,
): Promise<void> {
  const characterDetails = page.locator(".raid-signup-character:not([open])");
  if (
    (group === "Character" || group === "Specialization") &&
    (await characterDetails.count())
  )
    await characterDetails.locator("summary").click();
  const picker = page.getByRole("group", { name: group, exact: true });
  await picker.getByText(value, { exact: true }).click();
  await expect(
    picker.getByRole("radio", { name: value, exact: true }),
  ).toBeChecked();
}
async function openEventManagement(page: Page): Promise<void> {
  const closed = page.locator(".raid-management:not([open])");
  if (await closed.count()) await closed.locator("summary").click();
}
async function smokeScreen(
  page: Page,
  label: string,
  screenshot = true,
): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  for (const width of [1440, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect
      .poll(() =>
        page
          .locator(
            ".raid-main .raid-choice-art img, .raid-main .raid-portrait img",
          )
          .evaluateAll((images) =>
            images.every((node) => {
              const image = node as HTMLImageElement;
              return (
                image.complete &&
                image.naturalWidth === 56 &&
                image.naturalHeight === 56
              );
            }),
          ),
      )
      .toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      `${label} at ${width}px`,
    ).toBe(true);
    expect(
      await page
        .locator(".raid-reserve-character .raid-portrait")
        .evaluateAll((portraits) =>
          portraits.every(
            (portrait) => portrait.getBoundingClientRect().width === 40,
          ),
        ),
      `${label} portrait bounds at ${width}px`,
    ).toBe(true);
    await expect
      .poll(() =>
        page.locator(".raid-event-cover img").evaluateAll((nodes) =>
          nodes.every((node) => {
            const image = node as HTMLImageElement;
            return (
              image.complete &&
              image.naturalWidth >= 1280 &&
              image.naturalHeight > 700
            );
          }),
        ),
      )
      .toBe(true);
    if (width === 1440 || width === 360) {
      const scan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(
        scan.violations.map((violation) => ({
          id: violation.id,
          targets: violation.nodes.map((node) => node.target),
        })),
        `${label} at ${width}px`,
      ).toEqual([]);
      if (screenshot)
        await page.screenshot({
          path: `artifacts/smoke-${label.replace(/[^a-z0-9-]/gi, "-")}-${width}.png`,
          fullPage: true,
        });
    }
  }
}
test.beforeAll(async () => {
  const url = new URL(process.env.DATABASE_URL || "");
  if (
    (process.env.FOREVER_RAIDS_ACCESS_MODE !== "members" &&
      !discordIds.every((id) =>
        process.env.FOREVER_RAIDS_PILOT_DISCORD_IDS?.includes(id),
      )) ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.port !== "55432"
  )
    throw new Error(
      "Use playwright.raids.config.ts and the isolated local database.",
    );
  for (const discordId of discordIds)
    memberIds.push(
      (
        await db.foreverMember.create({
          data: { discordId, displayName: "Synthetic local browser test" },
        })
      ).id,
    );
  catalogId = await stageCatalog(
    { ...raidCatalogFixture, sourcePatch: "browser-test-only" },
    "browser-test",
    db,
  );
  await reviewCatalog(
    catalogId,
    "browser-test",
    "published",
    "Synthetic local browser fixture only",
    db,
  );
  await mkdir("artifacts", { recursive: true });
  const staff = await db.foreverUser.create({
    data: {
      email: `raids-test-${randomUUID()}@example.invalid`,
      name: "Synthetic browser owner",
      role: "owner",
      passwordHash: await hash(randomBytes(32).toString("hex"), 12),
    },
  });
  staffId = staff.id;
  staffVersion = staff.updatedAt.toISOString();
});
test.afterAll(async () => {
  // Local-only fixture teardown. Production append-only protections remain unchanged.
  const url = new URL(process.env.DATABASE_URL || "postgresql://invalid");
  if (
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.port !== "55432" ||
    !memberIds.length
  )
    return;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const table of ["ForeverRaidAudit", "ForeverRaidLootSnapshot"])
      await client.query(`ALTER TABLE "${table}" DISABLE TRIGGER USER`);
    for (const table of [
      "ForeverRaidAudit",
      "ForeverRaidLootSnapshot",
      "ForeverRaidSignup",
    ])
      await client.query(
        `DELETE FROM "${table}" WHERE "eventId" IN (SELECT "id" FROM "ForeverRaidEvent" WHERE "organizerId" = ANY($1::text[]))`,
        [memberIds],
      );
    await client.query(
      'DELETE FROM "ForeverRaidEvent" WHERE "organizerId" = ANY($1::text[])',
      [memberIds],
    );
    await client.query(
      'DELETE FROM "ForeverMember" WHERE "id" = ANY($1::text[])',
      [memberIds],
    );
    await client.query('DELETE FROM "ForeverRaidCatalog" WHERE "id" = $1', [
      catalogId,
    ]);
    await client.query(
      'DELETE FROM "ForeverAuditLog" WHERE "entityType" = \'raid_catalog\' AND "entityId" = $1',
      [catalogId],
    );
    await client.query(
      'DELETE FROM "ForeverAuditLog" WHERE "entityType" = \'raid_catalog\' AND "entityId" IN (SELECT "id" FROM "ForeverRaidCatalog" WHERE "stagedBy" = $1)',
      [staffId],
    );
    await client.query(
      'DELETE FROM "ForeverRaidCatalog" WHERE "stagedBy" = $1',
      [staffId],
    );
    await client.query('DELETE FROM "ForeverUser" WHERE "id" = $1', [staffId]);
    for (const table of ["ForeverRaidAudit", "ForeverRaidLootSnapshot"])
      await client.query(`ALTER TABLE "${table}" ENABLE TRIGGER USER`);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
    await pool.end();
    await db.$disconnect();
  }
});
for (const role of ["tank", "healer"] as const) test(`${role} targets allow a third selection and roster errors remain visible`, async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const prefix = role === "tank" ? "Target" : "Zzhealer";
  const names = ["Alpha", "Beta", "Gamma"].map((suffix) => `${prefix} ${suffix}`);
  const service = raidService(db);
  const members = await Promise.all(
    memberIds.map((id) =>
      db.foreverMember.findUniqueOrThrow({ where: { id } }),
    ),
  );
  const id = await service.create(members[0], {
    requestKey: randomUUID(),
    game: "forever",
    realm: "",
    eventType: "raid",
    title: `Synthetic ${role} target browser check`,
    raidName: "Barrow Deeps",
    region: "EU",
    faction: "Alliance",
    ruleset: "PvP",
    localStart: "2035-11-05T19:00",
    durationMinutes: 120,
    signupMinutesBefore: 15,
    reserveMinutesBefore: 15,
    capacity: 10,
    roleCaps: { tank: 2, healer: 2, damage: 6 },
    admission: "open",
    description: "Synthetic local roster verification",
    catalogId: null,
    reserveLimit: 0,
    reserveLimits: null,
    allowDuplicates: false,
    hardReserves: [],
  });
  for (const [index, member] of members.entries()) {
    const character = await service.addCharacter(member, {
      name: names[index],
      className: role === "tank" ? "Warrior" : "Shaman",
      specialization: role === "tank" ? "Protection" : "Restoration",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
    });
    await service.signup(member, id, {
      characterId: character.id,
      specialization: role === "tank" ? "Protection" : "Restoration",
      role,
      acknowledge: true,
    });
    if (index < 2) {
      const current = await service.get(members[0], id);
      const signup = current.signups.find(
        (row) => row.character.name === character.name,
      )!;
      await service.manage(members[0], id, {
        action: "admit",
        version: current.version,
        signupId: signup.id,
        status: "accepted",
      });
    }
  }
  const before = await service.get(members[0], id);
  const third = before.signups.find(
    (row) => row.character.name === names[2],
  )!;
  await signIn(context);
  await page.goto(`/raids/${id}`);
  await expect(page.locator(".raid-notice.warning")).toHaveCount(0);
  await page
    .getByRole("button", { name: `Accept ${names[2]}`, exact: true })
    .click();
  const warning = page.locator(".raid-notice.warning");
  await expect(warning).toContainText(`3 ${role}s selected · target 2`);
  expect(
    (await db.foreverRaidSignup.findUniqueOrThrow({ where: { id: third.id } }))
      .status,
  ).toBe("accepted");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await warning.scrollIntoViewIfNeeded();
    await expect(warning).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `artifacts/${role}-target-warning-${width}.png`,
    });
  }
  await page.route(`**/api/raids/${id}`, async (route): Promise<void> => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 409,
        json: { error: "Synthetic roster conflict" },
      });
      return;
    }
    await route.continue();
  });
  await page
    .getByRole("button", { name: `Bench ${names[2]}`, exact: true })
    .click();
  const alert = page.locator("#event-roster").getByRole("alert");
  await expect(alert).toHaveText("Synthetic roster conflict");
  await expect(alert).toBeInViewport();
  expect(
    (await db.foreverRaidSignup.findUniqueOrThrow({ where: { id: third.id } }))
      .status,
  ).toBe("accepted");
});

test("Organizers edit signup class/spec on desktop/mobile without rewriting profiles or roster slots", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(120000);
  await signIn(context);
  const organizer = await db.foreverMember.findUniqueOrThrow({
    where: { id: memberIds[0] },
  });
  const targetMember = await db.foreverMember.findUniqueOrThrow({
    where: { id: memberIds[1] },
  });
  const otherMember = await db.foreverMember.findUniqueOrThrow({
    where: { id: memberIds[2] },
  });
  const service = raidService(db);
  const profile = await service.addCharacter(targetMember, {
    name: "Editor Player",
    className: "Paladin",
    specialization: "Retribution",
    region: "EU",
    faction: "Alliance",
    ruleset: "PvP",
  });
  const otherProfile = await service.addCharacter(otherMember, {
    name: "Editor Teammate",
    className: "Warrior",
    specialization: "Fury",
    region: "EU",
    faction: "Alliance",
    ruleset: "PvP",
  });
  const id = await service.create(organizer, {
    requestKey: randomUUID(),
    game: "forever",
    realm: "",
    eventType: "raid",
    title: "Local class and spec editing",
    raidName: raidCatalogFixture.raidName,
    region: "EU",
    faction: "Alliance",
    ruleset: "PvP",
    localStart: "2035-11-05T19:00",
    durationMinutes: 180,
    signupMinutesBefore: 15,
    reserveMinutesBefore: 15,
    capacity: 5,
    roleCaps: { tank: 1, healer: 1, damage: 3 },
    admission: "open",
    description: "Synthetic local signup editor verification",
    catalogId,
    reserveLimit: 1,
    reserveLimits: null,
    allowDuplicates: false,
    hardReserves: [],
  });
  await service.signup(targetMember, id, {
    characterId: profile.id,
    specialization: "Retribution",
    role: "damage",
    acknowledge: true,
  });
  await service.signup(otherMember, id, {
    characterId: otherProfile.id,
    specialization: "Fury",
    role: "damage",
    acknowledge: true,
  });
  await service.reserves(targetMember, id, { itemIds: [900001] });
  let before = await db.foreverRaidSignup.findFirstOrThrow({
    where: { eventId: id, memberId: targetMember.id },
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/raids/${id}`);
  const trigger = page.getByRole("button", {
    name: "Edit Editor Player's class and spec",
    exact: true,
  });
  const dialog = page.getByRole("dialog", {
    name: "Edit Editor Player’s class and spec",
    exact: true,
  });
  for (const [width, className, spec] of [
    [1440, "Druid", "Feral"],
    [390, "Priest", "Shadow"],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await trigger.click();
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Save player", exact: true }),
    ).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(trigger).toBeFocused();
    await trigger.click();
    const chooseBuild = async (): Promise<void> => {
      await dialog
        .getByRole("group", { name: "Class", exact: true })
        .getByText(className, { exact: true })
        .click();
      await expect(
        dialog.getByRole("radio", { name: className, exact: true }),
      ).toBeChecked();
      await expect(
        dialog.getByRole("button", { name: "Save player", exact: true }),
      ).toBeDisabled();
      await dialog
        .getByRole("group", { name: "Specialization", exact: true })
        .getByText(spec, { exact: true })
        .click();
      await expect(
        dialog.getByRole("radio", { name: spec, exact: true }),
      ).toBeChecked();
    };
    await chooseBuild();
    if (width === 1440) {
      await expect(
        dialog.getByRole("button", { name: "Save player", exact: true }),
      ).toBeDisabled();
      await dialog
        .getByRole("checkbox", { name: /Clear Editor Player’s 1 soft reserve/ })
        .check();
      const latest = await service.get(organizer, id);
      const teammate = latest.signups.find(
        (signup) => signup.character.name === "Editor Teammate",
      )!;
      await service.manage(organizer, id, {
        action: "edit_signup_character",
        version: latest.version,
        signupId: teammate.id,
        character: { className: "Warrior", specialization: "Arms" },
      });
      await dialog
        .getByRole("button", { name: "Save player", exact: true })
        .click();
      await expect(dialog.getByRole("alert")).toContainText(
        "The roster changed",
      );
      await expect(
        dialog.getByRole("radio", { name: "Feral", exact: true }),
      ).toBeChecked();
      await dialog
        .getByRole("button", { name: "Reload roster", exact: true })
        .click();
      await expect(dialog).not.toBeVisible();
      await trigger.click();
      await chooseBuild();
      await dialog
        .getByRole("checkbox", { name: /Clear Editor Player’s 1 soft reserve/ })
        .check();
    } else {
      await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      accessibility.violations.map((violation) => ({
        id: violation.id,
        targets: violation.nodes.map((node) => node.target),
      })),
    ).toEqual([]);
    await page.screenshot({
      path: `artifacts/signup-character-editor-${width}.png`,
    });
    await dialog
      .getByRole("button", { name: "Save player", exact: true })
      .click();
    await expect(dialog).not.toBeVisible();
    await expect(
      page
        .locator(".raid-party-player, .raid-roster > li")
        .filter({ has: trigger })
        .getByText(`${spec} · ${className}`, { exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(trigger).toBeVisible();
    const saved = await db.foreverRaidSignup.findUniqueOrThrow({
      where: { id: before.id },
    });
    expect(saved).toEqual({
      ...before,
      character: {
        ...(before.character as Record<string, unknown>),
        className,
        specialization: spec,
      },
      reserves: [],
    });
    expect(
      (
        await db.foreverCharacter.findUniqueOrThrow({
          where: { id: profile.id },
        })
      ).className,
    ).toBe("Paladin");
    if (width === 1440) {
      const latest = await service.get(organizer, id);
      await service.manage(organizer, id, {
        action: "admit",
        version: latest.version,
        signupId: before.id,
        status: "accepted",
      });
      before = await db.foreverRaidSignup.findUniqueOrThrow({
        where: { id: before.id },
      });
      await page.reload();
      await expect(
        page.locator(".raid-party-player").filter({ has: trigger }),
      ).toBeVisible();
    }
  }
  expect(errors).toEqual([]);
  const memberContext = await browser.newContext();
  try {
    await signIn(memberContext, 1);
    const memberPage = await memberContext.newPage();
    await memberPage.goto(`/raids/${id}`);
    await expect(
      memberPage.getByRole("button", { name: /class and spec/ }),
    ).toHaveCount(0);
    await expect(
      memberPage.getByText(/Your event signup is Shadow Priest/),
    ).toBeVisible();
    await memberPage
      .getByLabel("Change character and specialization", { exact: true })
      .click();
    await expect(
      memberPage
        .getByRole("group", { name: "Specialization", exact: true })
        .getByRole("radio", { name: "Retribution", exact: true }),
    ).toBeChecked();
    const event = await service.get(organizer, id);
    const response = await memberPage.request.post(`/api/raids/${id}`, {
      headers: { Origin: origin },
      data: {
        operation: "manage",
        input: {
          action: "edit_signup_character",
          version: event.version,
          signupId: before.id,
          character: { className: "Druid", specialization: "Feral" },
        },
      },
    });
    expect(response.status()).toBe(403);
  } finally {
    await memberContext.close();
  }
});

test("Member beta admits non-allowlisted members and enforces fixed, confirmed posting without granting event or channel administration", async ({
  page,
  context,
  browser,
}) => {
  test.skip(
    process.env.FOREVER_RAIDS_ACCESS_MODE !== "members",
    "Run the dedicated member beta configuration.",
  );
  test.setTimeout(180000);
  expect(process.env.FOREVER_RAIDS_PILOT_DISCORD_IDS).not.toContain(
    discordIds[1],
  );
  await signIn(context, 1);
  await page.goto("/raids/new");
  await expect(
    page.getByRole("heading", { name: "Create event", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Discord channel", { exact: true })).toHaveCount(
    0,
  );
  expect((await page.request.get("/api/raids/channels")).status()).toBe(403);
  await page.getByLabel("Event type", { exact: true }).selectOption("social");
  await page.getByLabel("Title", { exact: true }).fill("Member beta gathering");
  await page
    .getByLabel("Activity / location", { exact: true })
    .fill("Stormwind gathering");
  await page.getByLabel(/Starts \(Central/).fill("2035-11-05T19:00");
  await expect(
    page.getByText("Community / #event-beta", { exact: true }).first(),
  ).toBeVisible();
  const confirmation = page.getByLabel(
    /I confirm this event and its character roster/,
  );
  await expect(confirmation).toHaveAttribute("required", "");
  await smokeScreen(page, "member-beta-create");
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/new$/);
  await confirmation.check();
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
  const id = page.url().split("/").pop()!;
  const record = await db.foreverRaidEvent.findUniqueOrThrow({
    where: { id },
    include: { discordPost: true },
  });
  expect(record.organizerId).toBe(memberIds[1]);
  expect(record.audience).toContain(discordIds[1]);
  expect(record.discordPost?.channelId).toBe("1556000000000000074");
  expect(record.discordPost?.visibility).toBe("community");
  expect(record.discordPost?.confirmedAt).not.toBeNull();
  await expect(
    page.getByRole("button", { name: "Edit event", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Change history" }),
  ).toBeVisible();
  const other = await browser.newContext();
  try {
    await signIn(other, 0);
    const viewer = await other.newPage();
    await viewer.goto(`/raids/${id}`);
    await expect(
      viewer.getByRole("heading", {
        name: "Member beta gathering",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      viewer.getByRole("button", { name: "Edit event", exact: true }),
    ).toHaveCount(0);
    expect(
      (await viewer.request.get(`/api/raids/${id}/history`)).status(),
    ).toBe(200);
    await smokeScreen(viewer, "member-beta-preview");
  } finally {
    await other.close();
  }
});

test("Private routes reject anonymous data and member cookies never grant admin access", async ({
  page,
  context,
}) => {
  const response = await page.request.get("/api/raids");
  expect(response.status()).toBe(401);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(response.headers()["x-robots-tag"]).toContain("noindex");
  const channels = await page.request.get("/api/raids/channels");
  expect(channels.status()).toBe(401);
  expect(channels.headers()["cache-control"]).toContain("no-store");
  const anonymousUpdate = await page.request.patch(
    "/api/community/characters",
    {
      headers: { Origin: origin },
      data: { id: "not-owned", specialization: "Fury" },
    },
  );
  expect(anonymousUpdate.status()).toBe(401);
  const authResponse = await page.request.get("/api/community/auth/providers");
  expect(authResponse.status()).toBe(200);
  expect(authResponse.headers()["cache-control"]).toContain("no-store");
  expect(authResponse.headers()["referrer-policy"]).toBe("no-referrer");
  for (const path of [
    "/raids",
    "/raids/new",
    "/account/characters",
    "/raids/anonymous-smoke",
  ]) {
    await page.goto(path);
    await expect(
      page.getByRole("button", { name: "Sign in with Discord", exact: true }),
    ).toBeVisible();
  }
  await smokeScreen(page, "anonymous-access");
  await signIn(context);
  await page.goto("/admin/raids");
  await expect(page).toHaveURL(/\/login/);
  const crossOrigin = await page.request.post("/api/community/characters", {
    headers: { Origin: "https://untrusted.invalid" },
    data: {},
  });
  expect(crossOrigin.status()).toBe(403);
  const crossOriginUpdate = await page.request.patch(
    "/api/community/characters",
    {
      headers: { Origin: "https://untrusted.invalid" },
      data: {},
    },
  );
  expect(crossOriginUpdate.status()).toBe(403);
});
test("Discord sign-in keeps the requested destination and uses the member OAuth callback", async ({
  page,
  context,
}) => {
  await page.route("https://discord.com/**", async (route) => {
    await route.fulfill({
      contentType: "text/html",
      body: "<title>Intercepted Discord authorization</title>",
    });
  });
  await page.goto("/account/characters");
  await page
    .getByRole("button", { name: "Sign in with Discord", exact: true })
    .click();
  await expect(page).toHaveURL(
    /^https:\/\/discord\.com\/api\/oauth2\/authorize/,
  );
  const authorization = new URL(page.url());
  expect(authorization.searchParams.get("redirect_uri")).toBe(
    `${origin}/api/community/auth/callback/discord`,
  );
  expect(authorization.searchParams.get("scope")).toBe("identify");
  expect(authorization.searchParams.get("state")).toBeTruthy();
  expect(authorization.searchParams.get("code_challenge_method")).toBe("S256");
  const cookies = await context.cookies(origin);
  expect(
    decodeURIComponent(
      cookies.find((cookie) => cookie.name === "forever-member.callbackUrl")
        ?.value || "",
    ),
  ).toBe(`${origin}/account/characters`);
  expect(
    cookies.find((cookie) => cookie.name === "forever-member.state")?.httpOnly,
  ).toBe(true);
});
test("Discord callback preserves the authorized loopback origin and records a real member session", async ({
  page,
}) => {
  await page.route("https://discord.com/**", async (route) => {
    await route.fulfill({
      contentType: "text/html",
      body: "<title>Synthetic Discord authorization</title>",
    });
  });
  await page.goto("/raids/new");
  await page
    .getByRole("button", { name: "Sign in with Discord", exact: true })
    .click();
  await expect(page).toHaveURL(
    /^https:\/\/discord\.com\/api\/oauth2\/authorize/,
  );
  const authorization = new URL(page.url());
  expect(authorization.searchParams.get("redirect_uri")).toBe(
    `${origin}/api/community/auth/callback/discord`,
  );
  const callback = new URL(authorization.searchParams.get("redirect_uri")!);
  callback.searchParams.set("code", "synthetic-browser-authorization-code");
  callback.searchParams.set("state", authorization.searchParams.get("state")!);
  callback.searchParams.set("iss", "https://discord.com");
  await page.goto(callback.href);
  await expect(page).toHaveURL(`${origin}/raids/new`);
  await expect(
    page.getByRole("heading", { name: "Create event", exact: true }),
  ).toBeVisible();
  const response = await page.request.get("/api/community/auth/session");
  expect(response.status()).toBe(200);
  const session: { user: { id: string } } = await response.json();
  expect(session.user.id).toBe(memberIds[0]);
});
test("Invalid Discord callbacks return a private error redirect instead of HTTP 500", async ({
  page,
}) => {
  const response = await page.request.get(
    "/api/community/auth/callback/discord?code=synthetic-invalid-code&state=synthetic-invalid-state",
    { maxRedirects: 0 },
  );
  expect(response.status()).toBe(302);
  expect(response.headers()["cache-control"]).toBe("private, no-store");
  expect(response.headers()["referrer-policy"]).toBe("no-referrer");
  expect(response.headers()["location"]).toBe(
    `${origin}/raids?error=Configuration`,
  );
  await page.goto(response.headers()["location"]);
  await expect(page.locator('.raid-sign-in-error[role="alert"]')).toContainText(
    "Discord sign-in is temporarily unavailable",
  );
});
test("Non-member sessions see the join-server dialog and cannot access member APIs", async ({
  page,
  context,
}) => {
  await signIn(context, 2);
  await page.goto("/raids");
  const dialog = page.getByRole("dialog", {
    name: "Join one of our Discord servers",
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("link", { name: /Join WoW Forever/ }),
  ).toHaveAttribute("href", /^https:\/\/discord\.(gg|com)\//);
  await expect(
    dialog.getByRole("link", { name: /Join KFC Guild/ }),
  ).toHaveAttribute("href", /^https:\/\/discord\.(gg|com)\//);
  await expect(page.locator(".raid-sign-in-error[role='alert']")).toContainText(
    "Join KFC Guild or WoW Forever Discord",
  );
  expect((await page.request.get("/api/raids")).status()).toBe(403);
  for (const width of [1440, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await page.screenshot({ path: `artifacts/raids-membership-${width}.png` });
  }
  await dialog.getByRole("button", { name: "Close dialog" }).click();
  await expect(dialog).not.toBeVisible();
});
test("Owner can stage and review a source bundle; staff cookies do not grant member access", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await signInStaff(context);
  await page.goto("/admin/raids");
  await page.getByLabel("Authorized source bundle").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from("not json"),
  });
  await page
    .getByRole("button", { name: "Stage catalog", exact: true })
    .click();
  await expect(page.locator('.raid-notice[role="alert"]')).toHaveText(
    "The source bundle is not valid JSON.",
  );
  await page.getByLabel("Authorized source bundle").setInputFiles({
    name: "synthetic-catalog.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        ...raidCatalogFixture,
        raidName: "Synthetic admin catalog",
        sourcePatch: "admin-browser-test-only",
      }),
    ),
  });
  await page
    .getByRole("button", { name: "Stage catalog", exact: true })
    .click();
  const review = page.locator(".raid-catalog-review").filter({
    has: page.getByRole("heading", {
      name: "Synthetic admin catalog",
      exact: true,
    }),
  });
  await expect(review.getByText("staged", { exact: true })).toBeVisible();
  await review
    .getByLabel("Review evidence & decision")
    .fill("Reviewed synthetic fixture in isolated local test only");
  await review
    .getByRole("button", { name: "Publish reviewed catalog", exact: true })
    .click();
  await expect(review.getByText("published", { exact: true })).toBeVisible();
  await smokeScreen(page, "catalog-published");
  await page.goto("/account/characters");
  await expect(
    page.getByText("Discord sign-in required.", { exact: true }),
  ).toBeVisible();
});
test("Character validation, failed requests and retry work without losing form values", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await signIn(context);
  await page.goto("/raids");
  await expect(
    page.getByRole("heading", { name: "No events yet" }),
  ).toBeVisible();
  await smokeScreen(page, "events-empty");
  await page.goto("/account/characters");
  await expect(page.getByText("No characters added.")).toBeVisible();
  const ruleset = page.getByLabel("Character ruleset", { exact: true });
  await expect(ruleset).toHaveValue("PvP");
  await ruleset.selectOption("PvE");
  await expect(ruleset).toHaveValue("PvE");
  await ruleset.selectOption("PvP");
  const name = page.getByLabel("Full character name", { exact: true });
  const spec = page.getByRole("group", { name: "Specialization", exact: true });
  await expect(spec.getByRole("radio", { checked: true })).toHaveCount(0);
  for (const className of classes) {
    await chooseArtwork(page, "Class", className);
    await expect(spec.getByRole("radio")).toHaveCount(3);
    expect(
      await spec
        .getByRole("radio")
        .evaluateAll((inputs) =>
          inputs.map((input) => input.getAttribute("aria-label")),
        ),
    ).toEqual([...specializationsByClass[className]]);
    await expect
      .poll(() =>
        spec
          .locator("img")
          .evaluateAll((images) =>
            images.every(
              (node) =>
                (node as HTMLImageElement).complete &&
                (node as HTMLImageElement).naturalWidth === 56,
            ),
          ),
      )
      .toBe(true);
  }
  await chooseArtwork(page, "Class", "Warrior");
  await chooseArtwork(page, "Specialization", "Fury");
  await chooseArtwork(page, "Class", "Priest");
  await expect(spec.getByRole("radio", { checked: true })).toHaveCount(0);
  await chooseArtwork(page, "Class", "Warrior");
  await spec.getByRole("radio", { name: "Arms", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(
    spec.getByRole("radio", { name: "Fury", exact: true }),
  ).toBeChecked();
  await name.fill("Invalid123");
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(
    page.locator('#character-name-error[role="alert"]'),
  ).toContainText("first and last name");
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toBeFocused();
  await smokeScreen(page, "characters-invalid");
  const invalid = await page.request.post("/api/community/characters", {
    headers: { Origin: origin },
    data: {
      name: "Bad123",
      className: "Warrior",
      specialization: "Fury",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
    },
  });
  expect(invalid.status()).toBe(400);
  expect((await invalid.json()).error).not.toContain("pattern");
  await name.fill("  Tester   Fullname  ");
  await page
    .getByLabel("Character ruleset", { exact: true })
    .selectOption("PvP");
  await page.route("**/api/community/characters", async (route) => {
    await route.fulfill({
      status: 502,
      contentType: "text/html",
      body: "Bad Gateway",
    });
  });
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(page.locator('.raid-notice[role="alert"]')).toHaveText(
    "The request failed. Try again.",
  );
  await expect(name).toHaveValue("  Tester   Fullname  ");
  await page.unroute("**/api/community/characters");
  await page.route("**/api/community/characters", async (route) => {
    await route.abort("failed");
  });
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(page.locator('.raid-notice[role="alert"]')).toContainText(
    "Check your connection",
  );
  await page.unroute("**/api/community/characters");
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(
    page.getByText("Tester Fullname", { exact: true }),
  ).toBeVisible();
  await expect(name).toHaveValue("");
  await expect(spec.getByRole("radio", { checked: true })).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Edit specialization for Tester Fullname",
      exact: true,
    })
    .click();
  await chooseArtwork(
    page,
    "Default specialization for Tester Fullname",
    "Protection",
  );
  await smokeScreen(page, "character-editor-open");
  const heldPatch: { route: Route | null } = { route: null };
  await page.route("**/api/community/characters", async (route) => {
    if (route.request().method() === "PATCH") heldPatch.route = route;
    else await route.continue();
  });
  await page
    .getByRole("button", {
      name: "Save specialization for Tester Fullname",
      exact: true,
    })
    .click();
  await expect.poll(() => Boolean(heldPatch.route)).toBe(true);
  await expect(
    page.getByRole("button", {
      name: "Edit specialization for Tester Fullname",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", {
      name: "Cancel editing Tester Fullname",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    page
      .getByRole("group", {
        name: "Default specialization for Tester Fullname",
        exact: true,
      })
      .getByRole("radio", { name: "Protection", exact: true }),
  ).toBeDisabled();
  if (!heldPatch.route) throw new Error("Missing held test request");
  await heldPatch.route.fulfill({
    status: 503,
    contentType: "application/json",
    body: JSON.stringify({ error: "Temporary test failure. Try again." }),
  });
  await expect(
    page.locator('.raid-character-editor [role="alert"]'),
  ).toContainText("Temporary test failure");
  await expect(
    page
      .getByRole("group", {
        name: "Default specialization for Tester Fullname",
        exact: true,
      })
      .getByRole("radio", { name: "Protection", exact: true }),
  ).toBeChecked();
  await page.unroute("**/api/community/characters");
  await page
    .getByRole("button", {
      name: "Save specialization for Tester Fullname",
      exact: true,
    })
    .click();
  await expect(page.getByText("Default saved.", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Edit specialization for Tester Fullname",
      exact: true,
    }),
  ).toBeFocused();
  await expect(page.locator(".raid-character-list")).toContainText(
    "Protection",
  );
  const saved = await page.request.get("/api/community/characters");
  const savedBody: { characters: { id: string; specialization: string }[] } =
    await saved.json();
  expect(savedBody.characters[0].specialization).toBe("Protection");
  const wrongSpec = await page.request.patch("/api/community/characters", {
    headers: { Origin: origin },
    data: { id: savedBody.characters[0].id, specialization: "Holy" },
  });
  expect(wrongSpec.status()).toBe(400);
  await chooseArtwork(page, "Specialization", "Arms");
  await name.fill("Tester Fullname");
  await page
    .getByLabel("Character ruleset", { exact: true })
    .selectOption("PvP");
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(page.locator('.raid-notice[role="alert"]')).toContainText(
    "already exists",
  );
  const longestName = "A".repeat(40);
  await name.fill(longestName);
  await page.getByLabel("Region", { exact: true }).selectOption("OCE");
  await page.getByLabel("Faction", { exact: true }).selectOption("Horde");
  await page
    .getByLabel("Character ruleset", { exact: true })
    .selectOption("RP");
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(page.getByText(longestName, { exact: true })).toBeVisible();
  await expect(ruleset).toHaveValue("PvP");
  await smokeScreen(page, "characters-populated");
  const firstEdit = page.getByRole("button", {
    name: `Edit specialization for ${longestName}`,
    exact: true,
  });
  await firstEdit.click();
  await chooseArtwork(
    page,
    `Default specialization for ${longestName}`,
    "Fury",
  );
  await page
    .getByRole("button", { name: `Cancel editing ${longestName}`, exact: true })
    .click();
  await expect(firstEdit).toBeFocused();
  await expect(
    page.getByRole("group", {
      name: `Default specialization for ${longestName}`,
      exact: true,
    }),
  ).toHaveCount(0);
});
test("Artwork fallback, required spec selection and reduced-motion controls stay usable", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.route("**/ability_warrior_innerrage.jpg", (route) =>
    route.abort("failed"),
  );
  await page.goto("/account/characters");
  const spec = page.getByRole("group", { name: "Specialization", exact: true });
  const furyArt = spec
    .locator("label")
    .filter({ has: page.getByRole("radio", { name: "Fury", exact: true }) })
    .locator("img");
  await expect
    .poll(() =>
      furyArt.evaluate(
        (image) => new URL((image as HTMLImageElement).src).pathname,
      ),
    )
    .toBe("/images/raids/icons/classicon_warrior.jpg");
  await chooseArtwork(page, "Specialization", "Fury");
  await page.unroute("**/ability_warrior_innerrage.jpg");
  await chooseArtwork(page, "Class", "Priest");
  await page
    .getByLabel("Full character name", { exact: true })
    .fill("Required Test");
  let submitted = false;
  page.on("request", (request) => {
    if (
      request.url().endsWith("/api/community/characters") &&
      request.method() === "POST"
    )
      submitted = true;
  });
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  expect(
    await spec
      .getByRole("radio", { name: "Discipline", exact: true })
      .evaluate((input) => (input as HTMLInputElement).validity.valueMissing),
  ).toBe(true);
  expect(submitted).toBe(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const classPicker = page.getByRole("group", { name: "Class", exact: true });
  const mageTile = classPicker
    .locator("label")
    .filter({ has: page.getByRole("radio", { name: "Mage", exact: true }) });
  await mageTile.locator("img").click();
  await expect(
    classPicker.getByRole("radio", { name: "Mage", exact: true }),
  ).toBeChecked();
  await mageTile.hover();
  expect(
    await mageTile
      .locator(".raid-choice-face")
      .evaluate((tile) => getComputedStyle(tile).transitionDuration),
  ).toBe("0s");
  expect(
    await mageTile
      .locator(".raid-choice-face")
      .evaluate((tile) => getComputedStyle(tile).transform),
  ).toBe("none");
  await smokeScreen(page, "mage-picker");
  await chooseArtwork(page, "Class", "Hunter");
  await chooseArtwork(page, "Specialization", "Marksmanship");
  await smokeScreen(page, "hunter-picker");
  await chooseArtwork(page, "Class", "Warrior");
  await expect
    .poll(() =>
      furyArt.evaluate(
        (image) => new URL((image as HTMLImageElement).src).pathname,
      ),
    )
    .toBe("/images/raids/icons/ability_warrior_innerrage.jpg");
});
test("Event preview keeps party availability accurate and signup reachable on mobile", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await signIn(context, 1);
  await page.goto("/account/characters");
  await page
    .getByLabel("Full character name", { exact: true })
    .fill("Preview Guardian");
  await chooseArtwork(page, "Specialization", "Protection");
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(
    page.getByText("Preview Guardian", { exact: true }),
  ).toBeVisible();
  await page.goto("/raids/new");
  if (process.env.FOREVER_RAIDS_E2E_DISCORD === "true") {
    await expect(
      page.getByLabel("Discord channel", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel("Find a channel", { exact: true }),
    ).toHaveCount(0);
    await expect(page.locator(".raid-default-destination")).toContainText(
      "Private raid-manager test",
    );
    expect((await page.request.get("/api/raids/channels")).status()).toBe(403);
  }
  await page.getByLabel("Event type", { exact: true }).selectOption("questing");
  await page
    .getByLabel("Title", { exact: true })
    .fill(
      "A long Forever questing event title for our first community group power leveling adventure",
    );
  await page
    .getByLabel("Quest / zone", { exact: true })
    .fill(
      "Elwynn Forest + Westfall + Dun Morogh + Deadmines + Redridge + return quests",
    );
  await page.getByLabel(/Starts \(Central/).fill("2035-11-05T08:30");
  await page.getByLabel("Admission", { exact: true }).selectOption("approval");
  const submitted = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/raids",
  );
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
  const submittedInput = z
    .record(z.string(), z.unknown())
    .parse((await submitted).postDataJSON());
  if (process.env.FOREVER_RAIDS_E2E_DISCORD === "true") {
    for (const channelId of [
      "1556000000000000071",
      "1556000000000000072",
      "1556000000000000073",
    ]) {
      const forged = await page.request.post("/api/raids", {
        headers: { Origin: origin },
        data: {
          ...submittedInput,
          requestKey: randomUUID(),
          discordChannelId: channelId,
          confirmDiscordPublication: true,
        },
      });
      expect(forged.status()).toBe(403);
    }
    const createdId = new URL(page.url()).pathname.split("/").pop()!;
    const published = await db.foreverRaidDiscordPost.findUniqueOrThrow({
      where: { eventId: createdId },
    });
    expect(published.channelId).toBe("1556000000000000071");
  }
  await expect(page.locator(".raid-summary")).toContainText(
    "0 confirmed · 0 pending",
  );
  const rosterBuilder = page
    .locator(".raid-event-actions")
    .getByRole("link", { name: "Roster builder", exact: true });
  await expect(rosterBuilder).toHaveAttribute("href", "#event-roster");
  await rosterBuilder.click();
  await expect(
    page.getByRole("heading", { name: "Roster builder", exact: true }),
  ).toBeInViewport();
  await expect(page.locator(".raid-party-empty")).toHaveCount(5);
  await expect(page.locator(".raid-signup-character")).not.toHaveAttribute(
    "open",
    "",
  );
  await expect(page.locator(".raid-management")).not.toHaveAttribute(
    "open",
    "",
  );
  await expect(
    page.getByRole("heading", { name: "Soft reserves", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Join roster", exact: true }).click();
  await expect(page.locator(".raid-roster li")).toHaveCount(0);
  await page.getByLabel(/I accept this event/).check();
  await page.getByRole("button", { name: "Join roster", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Pending signups" }),
  ).toContainText("Preview Guardian (you)");
  await expect(page.locator(".raid-summary")).toContainText(
    "0 confirmed · 1 pending",
  );
  await expect(page.locator(".raid-party-empty")).toHaveCount(5);
  await page
    .getByRole("button", { name: "Accept Preview Guardian", exact: true })
    .click();
  await expect(page.locator(".raid-summary")).toContainText(
    "1 confirmed · 0 pending",
  );
  await expect(page.locator(".raid-party-empty")).toHaveCount(4);
  await expect(
    page.getByRole("region", { name: "Pending signups" }),
  ).toHaveCount(0);
  await smokeScreen(page, "event-preview-party");
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileAction = page.locator(".raid-mobile-signup");
  await expect(mobileAction).toBeVisible();
  await mobileAction
    .getByRole("link", { name: "View signup", exact: true })
    .click();
  const panel = page.getByRole("complementary", { name: "My signup" });
  await expect(panel).toBeFocused();
  await expect
    .poll(async () => {
      const panelBox = await panel.boundingBox();
      const actionBox = await mobileAction.boundingBox();
      return Boolean(
        panelBox &&
        actionBox &&
        panelBox.y >= 0 &&
        panelBox.y + panelBox.height <= actionBox.y,
      );
    })
    .toBe(true);
  await chooseArtwork(page, "Specialization", "Fury");
  await expect(
    page
      .getByRole("group", { name: "Role", exact: true })
      .getByRole("radio", { name: "Damage", exact: true }),
  ).toBeChecked();
  await page.getByLabel(/I accept this event/).check();
  await page
    .getByRole("button", { name: "Update signup", exact: true })
    .click();
  await expect(page.locator(".raid-visual-roster")).toContainText("Fury");
  await openEventManagement(page);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Lock roster", exact: true }).click();
  await expect(
    page.getByText("Signups closed.", { exact: true }),
  ).toBeVisible();
  await expect(mobileAction.getByRole("link")).toHaveCount(0);
  await expect(
    panel.getByRole("button", { name: "Update signup", exact: true }),
  ).toHaveCount(0);
  await smokeScreen(page, "event-preview-locked");
});
test("Planning, region times, approval, withdrawal and cancellation screens", async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  await signIn(context);
  await page.goto("/raids/new");
  await expect(
    page.getByLabel("Character ruleset", { exact: true }),
  ).toHaveValue("PvP");
  await smokeScreen(page, "event-create");
  await page
    .getByLabel("Title", { exact: true })
    .fill("Future Forever planning smoke");
  await page.getByLabel("Forever raid name").fill("Future planning raid");
  for (const [region, timezone] of [
    ["EU", "Central European"],
    ["OCE", "Sydney"],
    ["NA", "New York"],
  ]) {
    await page.getByLabel("Region", { exact: true }).selectOption(region);
    await expect(page.getByLabel(`Starts (${timezone} time)`)).toBeVisible();
  }
  await page.getByLabel("Faction", { exact: true }).selectOption("Horde");
  await page
    .getByLabel("Character ruleset", { exact: true })
    .selectOption("RP");
  await page.getByLabel(/Starts \(New York/).fill("2035-11-05T19:00");
  await page.getByLabel("Admission", { exact: true }).selectOption("approval");
  await page.getByLabel("Capacity", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page.locator('.raid-notice[role="alert"]')).toContainText(
    "A role limit cannot exceed total capacity.",
  );
  await page.getByLabel("Tanks", { exact: true }).fill("0");
  await page.getByLabel("Healer target", { exact: true }).fill("0");
  await page.getByLabel("Damage", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
  const eventId = page.url().split("/").pop()!;
  await expect(
    page.getByRole("link", { name: "Add a matching character" }),
  ).toBeVisible();
  await expect(
    page.getByText("Soft reserves disabled for this event."),
  ).toBeVisible();
  await expect(page.locator(".raid-summary")).toContainText("America/New_York");
  await smokeScreen(page, "event-no-matching-character");
  await page.getByRole("link", { name: "Add a matching character" }).click();
  await page.getByLabel("Full character name").fill("Future Planner");
  await chooseArtwork(page, "Specialization", "Fury");
  await page.getByLabel("Region", { exact: true }).selectOption("NA");
  await page.getByLabel("Faction", { exact: true }).selectOption("Horde");
  await page
    .getByLabel("Character ruleset", { exact: true })
    .selectOption("RP");
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(page.getByText("Future Planner", { exact: true })).toBeVisible();
  await page.goto(`/raids/${eventId}`);
  await page.getByRole("button", { name: "Join roster", exact: true }).click();
  await expect(page.locator(".raid-roster li")).toHaveCount(0);
  await page.getByLabel(/I accept this event/).check();
  await page.getByRole("button", { name: "Join roster", exact: true }).click();
  await expect(page.locator(".raid-roster .raid-badge")).toHaveText(
    "Awaiting approval",
  );
  await smokeScreen(page, "event-pending");
  await page
    .getByRole("button", { name: "Accept Future Planner", exact: true })
    .click();
  await expect(page.getByRole("region", { name: "Group 1" })).toContainText(
    "Future Planner",
  );
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(
    page.getByText("Signup withdrawn.", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".raid-roster li")).toHaveCount(0);
  await page.reload();
  await page.getByLabel(/I accept this event/).check();
  await expect(page.getByLabel(/I accept this event/)).toBeChecked();
  await page.getByRole("button", { name: "Join roster", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Pending signups" }),
  ).toContainText("Future Planner");
  await openEventManagement(page);
  await page.getByRole("button", { name: "Cancel event", exact: true }).click();
  await page
    .getByLabel("Cancellation reason")
    .fill("Rescheduling the synthetic local fixture");
  await page
    .getByRole("button", { name: "Confirm cancellation", exact: true })
    .click();
  await expect(page.locator(".raid-heading .raid-badge")).toHaveText(
    "cancelled",
  );
  await expect(
    page.getByText("Signups closed.", { exact: true }),
  ).toBeVisible();
  await smokeScreen(page, "event-cancelled");
  await page.goto("/raids");
  await expect(
    page.getByRole("heading", { name: "Future Forever planning smoke" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "All events", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Future Forever planning smoke" }),
  ).toBeVisible();
  await smokeScreen(page, "events-populated");
  expect(
    (await page.request.get("/api/raids/nonexistent-smoke-event")).status(),
  ).toBe(404);
  await page.goto("/raids/nonexistent-smoke-event");
  await expect(
    page.getByRole("heading", { name: "This page isn't here." }),
  ).toBeVisible();
});
test("All seven event variants create, display and accept the right kind of signup", async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  await signIn(context);
  await page.goto("/account/characters");
  await page
    .getByLabel("Full character name", { exact: true })
    .fill("Variant Hero");
  await chooseArtwork(page, "Specialization", "Fury");
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(page.getByText("Variant Hero", { exact: true })).toBeVisible();
  for (const eventType of eventTypes) {
    const definition = eventTypeDefinitions[eventType];
    await page.goto("/raids/new");
    await page
      .getByLabel("Event type", { exact: true })
      .selectOption(eventType);
    await expect(page.getByLabel("Capacity", { exact: true })).toHaveValue(
      String(definition.capacity),
    );
    await expect(
      page.getByLabel("Character ruleset", { exact: true }),
    ).toHaveValue("PvP");
    if (definition.combatRoles) {
      await expect(page.getByLabel("Tank target", { exact: true })).toHaveValue(
        String(definition.roleCaps.tank),
      );
      await expect(page.getByLabel("Healer target", { exact: true })).toHaveValue(
        String(definition.roleCaps.healer),
      );
      await expect(page.getByLabel("Damage", { exact: true })).toHaveValue(
        String(definition.roleCaps.damage),
      );
    } else {
      await expect(page.getByLabel("Tank target", { exact: true })).toHaveCount(0);
      await expect(page.getByLabel("Healer target", { exact: true })).toHaveCount(0);
      await expect(page.getByLabel("Damage", { exact: true })).toHaveCount(0);
    }
    await expect(page.getByLabel("Loot catalog", { exact: true })).toHaveCount(
      eventType === "raid" ? 1 : 0,
    );
    await page
      .getByLabel("Title", { exact: true })
      .fill(`Synthetic ${definition.label} event`);
    await page
      .getByLabel(definition.targetLabel, { exact: true })
      .fill(`Synthetic ${definition.label} activity`);
    await page.getByLabel(/Starts \(Central/).fill("2035-11-05T19:00");
    await smokeScreen(page, `create-${eventType}`);
    await page
      .getByRole("button", { name: "Create event", exact: true })
      .click();
    await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
    const eventId = page.url().split("/").pop()!;
    await expect(page.locator(".raid-heading")).toContainText(definition.label);
    await chooseArtwork(page, "Character", "Variant Hero");
    if (definition.combatRoles) {
      await chooseArtwork(page, "Specialization", "Fury");
      await chooseArtwork(page, "Role", "Damage");
    } else {
      await expect(
        page.getByRole("group", { name: "Specialization", exact: true }),
      ).toHaveCount(0);
      await expect(
        page.getByRole("group", { name: "Role", exact: true }),
      ).toHaveCount(0);
    }
    await page.getByLabel(/I accept this event/).check();
    await page
      .getByRole("button", { name: "Join roster", exact: true })
      .click();
    if (definition.combatRoles)
      await expect(page.getByRole("region", { name: "Group 1" })).toContainText(
        "Variant Hero",
      );
    else
      await expect(page.locator(".raid-roster .raid-badge")).toHaveText(
        "Confirmed",
      );
    await expect(page.locator(".raid-role-counts")).toHaveCount(
      definition.combatRoles ? 1 : 0,
    );
    await expect(
      page.getByRole("heading", { name: "Soft reserves", exact: true }),
    ).toHaveCount(eventType === "raid" ? 1 : 0);
    const saved: { event: { eventType: string; signups: { role: string }[] } } =
      await (await page.request.get(`/api/raids/${eventId}`)).json();
    expect(saved.event.eventType).toBe(eventType);
    expect(saved.event.signups[0].role).toBe(
      definition.combatRoles ? "damage" : "participant",
    );
    if (eventType === "social") {
      await expect(page.locator(".raid-role-label")).toHaveText("Participant");
      page.once("dialog", (dialog) => void dialog.accept());
      await openEventManagement(page);
      await page
        .getByRole("button", { name: "Lock roster", exact: true })
        .click();
      await expect(page.locator(".raid-heading .raid-badge")).toHaveText(
        "locked",
      );
      const exported: {
        payload: {
          schema: string;
          eventType: string;
          roster: { role: string }[];
        };
      } = await (await page.request.get(`/api/raids/${eventId}/export`)).json();
      expect(exported.payload.schema).toBe("forever-event-roster.v2");
      expect(exported.payload.eventType).toBe("social");
      expect(exported.payload.roster[0].role).toBe("participant");
    }
    await smokeScreen(page, `detail-${eventType}`);
  }
  await page.goto("/raids");
  for (const eventType of eventTypes) {
    await page
      .getByLabel("Event type", { exact: true })
      .selectOption(eventType);
    await expect(
      page.getByRole("heading", {
        name: `Synthetic ${eventTypeDefinitions[eventType].label} event`,
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await page.locator(".raid-event-row .muted").allTextContents(),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining(eventTypeDefinitions[eventType].label),
      ]),
    );
  }
  await page.getByLabel("Event type", { exact: true }).selectOption("all");
  await smokeScreen(page, "event-types-list");
});
test("Discord delivery status and post links render on desktop and mobile without sending messages", async ({
  page,
  context,
}) => {
  await signIn(context);
  await page.goto("/raids/new");
  await page.getByLabel("Event type", { exact: true }).selectOption("questing");
  await page
    .getByLabel("Title", { exact: true })
    .fill("Synthetic Discord delivery view");
  await page.getByLabel("Quest / zone", { exact: true }).fill("Test quest");
  await page.getByLabel(/Starts \(Central/).fill("2035-11-05T19:00");
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
  const id = page.url().split("/").pop()!;
  const event = await db.foreverRaidEvent.findUniqueOrThrow({ where: { id } });
  await db.foreverRaidDiscordPost.upsert({
    where: { eventId: id },
    update: {
      guildId: "1554316932948172940",
      channelId: "1556000000000000080",
      origin,
      status: "pending",
      desiredVersion: event.version,
    },
    create: {
      eventId: id,
      guildId: "1554316932948172940",
      channelId: "1556000000000000080",
      origin,
      status: "pending",
      desiredVersion: event.version,
    },
  });
  await page.reload();
  const section = page.getByRole("region", { name: "Discord publication" });
  await expect(section).toContainText(
    "pending · Sync pending · Pending website approval",
  );
  await smokeScreen(page, "event-discord-pending");
  await db.foreverRaidDiscordPost.update({
    where: { eventId: id },
    data: {
      status: "sent",
      messageId: "1556000000000000081",
      deliveredVersion: event.version,
    },
  });
  await page.reload();
  await expect(section).toContainText("sent · Roster synced");
  await expect(
    section.getByRole("link", { name: "Open Discord post" }),
  ).toHaveAttribute(
    "href",
    "https://discord.com/channels/1554316932948172940/1556000000000000080/1556000000000000081",
  );
  await smokeScreen(page, "event-discord-sent");
});
test("Every public page and published guide renders on desktop, tablet and mobile", async ({
  page,
}) => {
  test.setTimeout(600000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (entry) => {
    if (entry.type() === "error") errors.push(entry.text());
  });
  const guides = await db.foreverGuide.findMany({
    where: { published: true },
    select: { slug: true },
  });
  const guilds = await db.foreverGuild.findMany({
    where: { status: "approved" },
    select: { slug: true },
  });
  const paths = [
    ...new Set([
      "/",
      "/discord",
      "/guild-recruitment",
      "/guild-recruitment/new",
      "/lfg",
      "/lfg/new",
      "/guides",
      "/reports",
      "/reports/new",
      "/reports/status",
      "/appeals",
      "/addons",
      "/addons/wow-trader",
      "/addons/foreverguard",
      "/addons/foreverguard/changelog",
      "/transparency",
      "/contribute",
      "/faq",
      "/login",
      "/bot/shared-channels",
      "/bot/terms",
      "/bot/privacy",
      ...Object.keys(pages).map((key) => `/${key}`),
      ...guides.map((guide) => `/guides/${guide.slug}`),
      ...guilds.map((guild) => `/guilds/${guild.slug}`),
    ]),
  ];
  for (const path of paths) {
    await test.step(path, async () => {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      expect(
        await page.locator("img").evaluateAll(async (elements) => {
          const images = elements.filter(
            (element): element is HTMLImageElement =>
              element instanceof HTMLImageElement,
          );
          for (const image of images) {
            image.scrollIntoView({ block: "center", behavior: "instant" });
            await image.decode().catch(() => undefined);
          }
          window.scrollTo({ top: 0, behavior: "instant" });
          return images
            .filter((image) => !image.complete || !image.naturalWidth)
            .map((image) => image.getAttribute("src"));
        }),
        path,
      ).toEqual([]);
      await smokeScreen(page, `public${path}`);
      expect(errors, path).toEqual([]);
    });
  }
});
test("Every admin section and editor screen renders without changing live settings", async ({
  page,
  context,
}) => {
  test.setTimeout(600000);
  await signInStaff(context);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (entry) => {
    if (entry.type() === "error") errors.push(entry.text());
  });
  const guide = await db.foreverGuide.findFirst({ select: { id: true } });
  for (const path of [
    ...adminSections.map((section) => section.path),
    "/admin/guides?edit=new",
    "/admin/staff?edit=new",
    "/admin/addons?edit=new",
    ...(guide ? [`/admin/guides?edit=${guide.id}`] : []),
  ]) {
    await test.step(path.split("?")[0], async () => {
      const response = await page.goto(path);
      expect(response?.status(), path.split("?")[0]).toBe(200);
      await smokeScreen(page, `admin${path.split("?")[0]}`, false);
      expect(errors, path.split("?")[0]).toEqual([]);
    });
  }
});
test("Moderator catalog access is read-only and member revocation requires a fresh login", async ({
  page,
  context,
}) => {
  const moderator = await db.foreverUser.create({
    data: {
      email: `raids-moderator-${randomUUID()}@example.invalid`,
      name: "Synthetic moderator",
      role: "moderator",
      passwordHash: await hash(randomBytes(32).toString("hex"), 12),
    },
  });
  try {
    await signInStaff(context, moderator.id, moderator.updatedAt.toISOString());
    await page.goto("/admin/raids");
    await expect(
      page.getByRole("heading", { name: "Forever & TBC raid catalogs" }),
    ).toBeVisible();
    await expect(page.getByLabel("Authorized source bundle")).toHaveCount(0);
    const denied = await page.request.post("/api/admin/raids/catalog", {
      headers: { Origin: origin },
      data: { operation: "stage", bundle: raidCatalogFixture },
    });
    expect(denied.status()).toBe(403);
    await context.clearCookies();
    await signIn(context);
    await db.foreverMember.update({
      where: { id: memberIds[0] },
      data: { sessionVersion: 2 },
    });
    await page.goto("/account/characters");
    await expect(
      page.getByRole("button", { name: "Sign in with Discord", exact: true }),
    ).toBeVisible();
    expect((await page.request.get("/api/community/characters")).status()).toBe(
      401,
    );
  } finally {
    await db.foreverMember.update({
      where: { id: memberIds[0] },
      data: { sessionVersion: 1 },
    });
    await db.foreverUser.delete({ where: { id: moderator.id } });
  }
  await signIn(context);
  await page.goto("/raids");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Sign in with Discord", exact: true }),
  ).toBeVisible();
  expect((await page.request.get("/api/raids")).status()).toBe(401);
});
test("TBC realm-aware characters, raid presets and private channel selection work on desktop and mobile", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await signIn(context);
  await page.goto("/account/characters");
  await page.getByLabel("Game edition", { exact: true }).selectOption("tbc");
  await page.getByLabel("Character name", { exact: true }).fill("Tbctester");
  await page.getByLabel("Realm", { exact: true }).fill("Spineshatter");
  await chooseArtwork(page, "Specialization", "Fury");
  await smokeScreen(page, "tbc-character-form");
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(page.getByText("Tbctester", { exact: true })).toBeVisible();
  await page.goto("/raids/new");
  await page.getByLabel("Game edition", { exact: true }).selectOption("tbc");
  await expect(
    page.getByLabel("Loot catalog", { exact: true }).locator("option"),
  ).toHaveCount(1);
  await page
    .getByLabel("Raid preset", { exact: true })
    .selectOption("Black Temple");
  await expect(page.getByLabel("Capacity", { exact: true })).toHaveValue("25");
  await page
    .getByLabel("Raid preset", { exact: true })
    .selectOption("Karazhan");
  await expect(page.getByLabel("Capacity", { exact: true })).toHaveValue("10");
  await expect(page.getByLabel("Tanks", { exact: true })).toHaveValue("2");
  await expect(page.getByLabel("Healer target", { exact: true })).toHaveValue("2");
  await expect(page.getByLabel("Damage", { exact: true })).toHaveValue("6");
  await page
    .getByLabel("Title", { exact: true })
    .fill("Private TBC Karazhan experiment");
  await page.getByLabel("Realm", { exact: true }).fill("Spineshatter");
  await page.getByLabel(/Starts \(Central/).fill("2035-11-05T19:00");
  const deliveryEnabled = process.env.FOREVER_RAIDS_E2E_DISCORD === "true";
  if (deliveryEnabled)
    await page
      .getByLabel("Discord channel", { exact: true })
      .selectOption("1556000000000000072");
  await smokeScreen(page, "tbc-create-event");
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
  const id = page.url().split("/").pop()!;
  await expect(page.locator(".raid-heading")).toContainText("TBC Classic");
  await expect(page.locator(".raid-heading")).toContainText("spineshatter");
  await page.getByLabel(/I accept this event/).check();
  await page.getByRole("button", { name: "Join roster", exact: true }).click();
  await expect(page.locator(".raid-visual-roster")).toContainText("Tbctester");
  await smokeScreen(page, "tbc-event-roster");
  const record = await db.foreverRaidEvent.findUniqueOrThrow({
    where: { id },
    include: { discordPost: true },
  });
  expect(record.game).toBe("tbc");
  expect(record.realm).toBe("spineshatter");
  if (deliveryEnabled)
    expect(record.discordPost?.channelId).toBe("1556000000000000072");
  await page.goto("/raids");
  await page
    .getByLabel("Game edition", { exact: true })
    .selectOption("forever");
  await expect(
    page.getByRole("heading", {
      name: "Private TBC Karazhan experiment",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByLabel("Game edition", { exact: true }).selectOption("tbc");
  await expect(
    page.getByRole("heading", {
      name: "Private TBC Karazhan experiment",
      exact: true,
    }),
  ).toBeVisible();
  await smokeScreen(page, "tbc-event-browser");
});
test("Repeated roster drags between populated parties save without crashing React", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const service = raidService(db);
  const members = await Promise.all(
    memberIds.map((id) =>
      db.foreverMember.findUniqueOrThrow({ where: { id } }),
    ),
  );
  const eventId = await service.create(members[0], {
    requestKey: randomUUID(),
    game: "forever",
    realm: "",
    eventType: "raid",
    title: "Synthetic populated party drag regression",
    raidName: "Hyjal Summit",
    region: "EU",
    faction: "Alliance",
    ruleset: "PvP",
    localStart: "2035-11-05T19:00",
    durationMinutes: 120,
    signupMinutesBefore: 15,
    reserveMinutesBefore: 15,
    capacity: 20,
    roleCaps: { tank: 2, healer: 4, damage: 14 },
    admission: "automatic",
    description: "Synthetic local drag verification",
    catalogId: null,
    reserveLimit: 0,
    reserveLimits: null,
    allowDuplicates: false,
    hardReserves: [],
  });
  const names = ["Drag Alpha", "Drag Beta", "Drag Gamma"];
  for (const [index, member] of members.entries()) {
    const character = await service.addCharacter(member, {
      name: names[index],
      className: "Warrior",
      specialization: "Fury",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
    });
    await service.signup(member, eventId, {
      characterId: character.id,
      specialization: "Fury",
      role: "damage",
      acknowledge: true,
    });
  }
  const initial = await service.get(members[0], eventId);
  await service.manage(members[0], eventId, {
    action: "set_roster_layout",
    version: initial.version,
    assignments: initial.signups.map((signup) => {
      const index = names.indexOf(signup.character.name);
      return {
        signupId: signup.id,
        partyIndex: index === 2 ? 1 : 0,
        slotIndex: index === 1 ? 1 : 0,
      };
    }),
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (entry) => {
    if (
      entry.type() === "error" &&
      /removeChild|insertBefore/.test(entry.text())
    )
      errors.push(entry.text());
  });
  await signIn(context);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(`/raids/${eventId}`);
  const handle = page.getByRole("button", {
    name: "Move Drag Alpha",
    exact: true,
  });
  const group = (index: number): Locator =>
    page.getByRole("region", { name: `Group ${index + 1}`, exact: true });
  const player = (index: number, name: string): Locator =>
    group(index).locator(".raid-party-player").filter({ hasText: name });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1100 });
    const cardsFit = await page.locator(".raid-party-player").evaluateAll((cards) => cards.every((card) => {
      const identity = card.querySelector(".raid-roster-identity > div")!.getBoundingClientRect();
      const controls = card.querySelector(".raid-party-player-controls")!.getBoundingClientRect();
      const main = card.querySelector(".raid-party-player-main")!.getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      return identity.width >= 140 && controls.top >= main.bottom && controls.right <= bounds.right;
    }));
    expect(cardsFit, `Player labels and controls fit at ${width}px`).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.locator(".raid-party-grid").filter({ has: group(0) }).screenshot({ path: "artifacts/roster-cards-desktop.png" });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  await group(0).screenshot({ path: "artifacts/roster-cards-mobile.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await expect(player(0, "Drag Alpha").locator(".raid-discord-identity")).toHaveText("Synthetic nickname 61");
  await expect(player(0, "Drag Alpha").locator(".raid-discord-identity")).toHaveAttribute("href", "https://discord.com/users/1556000000000000061");
  await handle.dragTo(player(1, "Drag Gamma"));
  await page
    .getByRole("combobox", { name: "Move Drag Alpha to group", exact: true })
    .selectOption("2");
  await expect(group(2)).toContainText("Drag Alpha");
  expect(errors).toEqual([]);
  for (const target of [1, 0, 1, 0]) {
    const targetName = target === 1 ? "Drag Gamma" : "Drag Beta";
    await expect(handle).toBeEnabled();
    await handle.dragTo(player(target, targetName));
    await expect(group(target)).toContainText("Drag Alpha");
    await expect
      .poll(async () => {
        const event = await service.get(members[0], eventId);
        return event.signups.find(
          (signup) => signup.character.name === "Drag Alpha",
        )?.partyIndex;
      })
      .toBe(target);
    await expect(handle).toBeEnabled();
    expect(errors).toEqual([]);
  }
  for (const slotIndex of [1, 0]) {
    await handle.dragTo(player(0, "Drag Beta"));
    await expect
      .poll(async () => {
        const event = await service.get(members[0], eventId);
        return event.signups.find(
          (signup) => signup.character.name === "Drag Alpha",
        )?.slotIndex;
      })
      .toBe(slotIndex);
    await expect(handle).toBeEnabled();
  }

  const beforeCancel = await service.get(members[0], eventId);
  await handle.scrollIntoViewIfNeeded();
  const from = (await handle.boundingBox())!;
  const to = (await player(1, "Drag Gamma").boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 12,
  });
  const dragging = page.locator(
    '.raid-party-player.is-dragging:not([aria-hidden="true"])',
  );
  await expect(dragging).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(dragging).toHaveCount(0);
  await expect(group(0)).toContainText("Drag Alpha");
  expect((await service.get(members[0], eventId)).version).toBe(
    beforeCancel.version,
  );

  await page.route(`**/api/raids/${eventId}`, async (route): Promise<void> => {
    if (route.request().method() === "POST") {
      await route.fulfill({
        status: 409,
        json: { error: "Synthetic drag conflict" },
      });
    } else await route.continue();
  });
  await handle.dragTo(player(1, "Drag Gamma"));
  await expect(
    page.getByText("Synthetic drag conflict", { exact: true }),
  ).toBeVisible();
  await expect(group(0)).toContainText("Drag Alpha");
  expect((await service.get(members[0], eventId)).version).toBe(
    beforeCancel.version,
  );
  await page.unroute(`**/api/raids/${eventId}`);
  await handle.dragTo(player(1, "Drag Gamma"));
  await expect(group(1)).toContainText("Drag Alpha");
  await expect(handle).toBeEnabled();
  await page.reload();
  await expect(group(1)).toContainText("Drag Alpha");
  await page.getByRole("button", { name: "Bench Drag Gamma", exact: true }).click();
  const bench = page.getByRole("region", { name: "Bench", exact: true });
  await expect(bench).toContainText("Drag Gamma");
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(bench.getByRole("button", { name: "Edit Drag Gamma's class and spec" })).toBeVisible();
  expect(await bench.locator(".raid-roster-identity > div").evaluate((node) => node.getBoundingClientRect().width)).toBeGreaterThan(220);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await bench.screenshot({ path: "artifacts/roster-cards-bench-mobile.png" });
  expect(errors).toEqual([]);
});

test("Leaders reserve class slots without blocking the signup pool", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const service = raidService(db, undefined, { deferDiscordPublication: true });
  const members = await Promise.all(
    memberIds
      .slice(0, 3)
      .map((id) => db.foreverMember.findUniqueOrThrow({ where: { id } })),
  );
  const id = await service.create(members[0], {
    requestKey: randomUUID(),
    game: "forever",
    realm: "",
    eventType: "raid",
    title: "Synthetic class reservation",
    raidName: "Barrow Deeps",
    region: "EU",
    faction: "Alliance",
    ruleset: "PvP",
    localStart: "2035-11-05T19:00",
    durationMinutes: 120,
    signupMinutesBefore: 15,
    reserveMinutesBefore: 15,
    capacity: 2,
    roleCaps: { tank: 0, healer: 0, damage: 2 },
    admission: "open",
    description: "Synthetic browser fixture",
    catalogId: null,
    reserveLimit: 0,
    allowDuplicates: false,
    hardReserves: [],
  });
  const specs = [
    { name: "Selected Warrior", className: "Warrior", specialization: "Fury" },
    { name: "Waiting Warrior", className: "Warrior", specialization: "Fury" },
    {
      name: "Needed Shaman",
      className: "Shaman",
      specialization: "Enhancement",
    },
  ] as const;
  for (const [index, member] of members.entries()) {
    const character = await service.addCharacter(member, {
      ...specs[index],
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
    });
    await service.signup(member, id, {
      characterId: character.id,
      specialization: character.specialization,
      role: "damage",
      acknowledge: true,
    });
  }
  let event = await service.get(members[0], id);
  await service.manage(members[0], id, {
    action: "admit",
    version: event.version,
    signupId: event.signups.find(
      (row) => row.character.name === "Selected Warrior",
    )!.id,
    status: "accepted",
  });
  event = await service.get(members[0],id);
  await service.manage(members[0],id,{action:"set_roster_layout",version:event.version,assignments:event.signups.filter(row=>row.status==="accepted").map(row=>({signupId:row.id,partyIndex:0,slotIndex:1}))});
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(context);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`/raids/${id}`);
  await page
    .getByRole("button", {
      name: "Reserve class for Group 1 slot 1",
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Reserve a roster slot",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await dialog
    .getByLabel("Required class", { exact: true })
    .selectOption("Shaman");
  for (const width of [1440,390]) {
    await page.setViewportSize({width,height:1000});
    await dialog.screenshot({path:`artifacts/class-reservation-editor-${width}.png`});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await dialog
    .getByRole("button", { name: "Save reservation", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Group 1", exact: true })
      .getByText("Shaman · any role needed", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Accept Waiting Warrior", exact: true })
    .click();
  await expect(page.getByText(/No matching slot is available/)).toBeVisible();
  event = await service.get(members[0], id);
  expect(event.signups.filter((row) => row.status === "accepted")).toHaveLength(
    1,
  );
  await page
    .getByRole("button", { name: "Accept Needed Shaman", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Group 1", exact: true }),
  ).toContainText("Needed Shaman");
  await page
    .getByRole("button", { name: "Bench Needed Shaman", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "Group 1", exact: true })
      .getByText("Shaman · any role needed", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("region", { name: "Group 1", exact: true })
    .screenshot({ path: "artifacts/class-reserved-slot-mobile.png" });
  await page
    .getByRole("button", {
      name: "Edit class reservation for Group 1 slot 1",
      exact: true,
    })
    .click();
  await page
    .getByRole("dialog", { name: "Edit class reservation", exact: true })
    .getByRole("button", { name: "Remove reservation", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Reserve class for Group 1 slot 1",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Accept Waiting Warrior", exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Group 1", exact: true }),
  ).toContainText("Waiting Warrior");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("Leaders remove roster players and organize substitutes without adding active seats", async ({ page, context }) => {
  test.setTimeout(120000);
  const service = raidService(db, undefined, { deferDiscordPublication: true });
  const members = await Promise.all(memberIds.slice(0, 3).map((id) => db.foreverMember.findUniqueOrThrow({ where: { id } })));
  const eventId = await service.create(members[0], {
    requestKey: randomUUID(), game: "forever", realm: "", eventType: "raid",
    title: "Synthetic reserve groups", raidName: "Barrow Deeps", region: "EU", faction: "Alliance", ruleset: "PvP",
    localStart: "2035-11-05T19:00", durationMinutes: 120, signupMinutesBefore: 15, reserveMinutesBefore: 15,
    capacity: 10, roleCaps: { tank: 2, healer: 2, damage: 6 }, admission: "open", description: "Synthetic reserve browser fixture",
    catalogId: null, reserveLimit: 0, allowDuplicates: false, hardReserves: [],
  });
  for (const [index, member] of members.entries()) {
    const character = await service.addCharacter(member, { name: ["Active Hero", "Reserve Alpha", "Reserve Bravo"][index], className: "Warrior", specialization: "Fury", region: "EU", faction: "Alliance", ruleset: "PvP" });
    await service.signup(member, eventId, { characterId: character.id, specialization: "Fury", role: "damage", acknowledge: true });
  }
  let event = await service.get(members[0], eventId);
  const selected = event.signups.find((signup) => signup.character.name === "Active Hero")!;
  await service.manage(members[0], eventId, { action: "admit", version: event.version, signupId: selected.id, status: "accepted" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(context);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`/raids/${eventId}`);
  const active = page.getByRole("region", { name: "Group 1", exact: true });
  const reserveSection = page.getByRole("region", { name: "Reserve groups", exact: true });
  const reserve = (index: number): Locator => page.getByRole("region", { name: `Reserve group ${index}`, exact: true });
  await active.getByRole("button", { name: "Remove Active Hero from roster", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Remove Active Hero from roster?", exact: true });
  await expect(dialog).toContainText("stay in Signed up");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(active).toContainText("Active Hero");
  await page.getByRole("button", { name: "Bench Reserve Alpha", exact: true }).click();
  await expect(page.getByRole("region", { name: "Bench", exact: true })).toContainText("Reserve Alpha");
  await reserveSection.getByRole("button", { name: "Add reserve group", exact: true }).click();
  await expect(reserve(1)).toContainText("0/5");
  await reserve(1).getByRole("combobox", { name: "Add substitute to reserve group 1", exact: true }).selectOption({ label: "Reserve Alpha · damage" });
  await expect(reserve(1)).toContainText("Reserve Alpha");
  await reserveSection.getByRole("button", { name: "Add reserve group", exact: true }).click();
  await expect(reserve(2)).toContainText("0/5");
  event = await service.get(members[0], eventId);
  await reserve(1).getByLabel("Reserve group for Reserve Alpha", { exact: true }).selectOption(event.reserveGroups![1].id);
  await expect(reserve(2)).toContainText("Reserve Alpha");
  await expect(reserve(1)).not.toContainText("Reserve Alpha");
  await page.reload();
  await expect(reserve(2)).toContainText("Reserve Alpha");
  await expect(active).toContainText("1/5");
  await expect(reserveSection).toContainText("do not count toward the 10-player roster");
  await reserveSection.screenshot({ path: "artifacts/reserve-groups-mobile.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await reserve(2).getByRole("button", { name: "Add Reserve Alpha to roster", exact: true }).click();
  await expect(active).toContainText("Reserve Alpha");
  await expect(reserve(2)).not.toContainText("Reserve Alpha");
  await active.getByRole("button", { name: "Remove Active Hero from roster", exact: true }).click();
  await page.route(`**/api/raids/${eventId}`, async (route): Promise<void> => {
    if (route.request().method() === "POST") await route.fulfill({ status: 409, json: { error: "Synthetic roster conflict" } });
    else await route.continue();
  });
  await dialog.getByRole("button", { name: "Remove from roster", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Synthetic roster conflict");
  await expect(active).toContainText("Active Hero");
  await page.unroute(`**/api/raids/${eventId}`);
  await dialog.getByRole("button", { name: "Remove from roster", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(active).not.toContainText("Active Hero");
  await expect(page.getByRole("region", { name: "Open signups", exact: true })).toContainText("Active Hero");
  await reserve(1).getByRole("button", { name: "Delete reserve group 1", exact: true }).click();
  await expect(reserve(2)).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await reserveSection.screenshot({ path: "artifacts/reserve-groups-desktop.png" });
  expect(errors).toEqual([]);
});

test("Selected player cards expose bench and a manual attendance dialog", async ({ page, context }) => {
  const organizer = await db.foreverMember.findUniqueOrThrow({where:{id:memberIds[0]}});
  const event = await db.foreverRaidEvent.create({data:{requestKey:randomUUID(),requestHash:"a".repeat(64), organizerId:organizer.id, audience:discordIds, game:"forever", realm:"", eventType:"raid",title:"Synthetic manual attendance",reserveLimit:0,allowDuplicates:false,raidName:"Hyjal Summit",region:"EU",faction:"Alliance",ruleset:"PvP",description:"Synthetic browser fixture",startsAt:new Date("2035-11-05T18:00Z"),endsAt:new Date("2035-11-05T20:00Z"),signupClosesAt:new Date("2035-11-05T17:45Z"),reservesCloseAt:new Date("2035-11-05T17:45Z"),capacity:20,roleCaps:{tank:2,healer:4,damage:14},admission:"open",hardReserves:[]}});
  const service=raidService(db);
  const character=await service.addCharacter(organizer,{name:"Manual Hero",className:"Warrior",specialization:"Fury",region:"EU",faction:"Alliance",ruleset:"PvP"});
  await service.signup(organizer,event.id,{characterId:character.id,specialization:"Fury",role:"damage",acknowledge:true});
  let view=await service.get(organizer,event.id);
  const signup=view.signups[0];
  await service.manage(organizer,event.id,{action:"admit",version:view.version,signupId:signup.id,status:"accepted"});
  view=await service.get(organizer,event.id);
  const publication=await db.foreverRaidRosterPublication.create({data:{eventId:event.id,actorId:organizer.id,requestKey:randomUUID(),requestHash:"a".repeat(64),deadline:new Date("2020-01-01"),preparation:{},roster:[]}});
  let savedReason="";
  await page.route(`**/api/raids/${event.id}/confirmations`,async(route):Promise<void>=>{
    if(route.request().method()==="POST"){
      const body=z.object({operation:z.literal("manual"),invitationId:z.string(),reason:z.string()}).parse(route.request().postDataJSON());savedReason=body.reason;
    }
    await route.fulfill({json:{organizer:true,version:view.version,latestAmendment:0,invitations:[{id:randomUUID(),signupId:signup.id,version:1,state:"expired",deadline:"2020-01-01T00:00:00.000Z",repliedAt:null,reason:null,delivery:"sent",directMessages:true,preparation:{musterMinutes:15,meeting:"",voiceUrl:"",guideUrl:"",general:"Synthetic rules",tank:"",healer:"",damage:"",reminders:false},offer:{title:event.title,game:"forever",raidName:event.raidName,realm:"",character:signup.character,role:"damage",partyIndex:0,startsAt:event.startsAt.toISOString(),endsAt:event.endsAt.toISOString(),organizerId:organizer.id,organizerDiscordId:organizer.discordId,leader:"Synthetic leader",description:"Synthetic rules",policyChecksum:"a".repeat(64),reserveLimit:0,allowDuplicates:false,hardReserves:[],discordUrl:"https://discord.com/channels/1411533815356194968/1557000000000000012/1557000000000000013"}}]}});
  });
  try{
    await signIn(context);await page.setViewportSize({width:390,height:900});await page.goto(`/raids/${event.id}`);
    const group=page.getByRole("region",{name:"Group 1",exact:true});
    await expect(group.getByRole("button",{name:"Bench Manual Hero",exact:true})).toHaveText(/Bench/);
    await group.screenshot({path:"artifacts/attendance-card-mobile.png"});
    await group.getByRole("button",{name:"Confirm Manual Hero manually",exact:true}).click();
    const dialog=page.getByRole("dialog",{name:"Confirm Manual Hero manually",exact:true});await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button",{name:"Confirm attendance",exact:true})).toBeDisabled();
    await dialog.getByLabel("How did you verify attendance?").fill("Confirmed together in voice");
    await dialog.screenshot({path:"artifacts/manual-attendance-mobile.png"});
    await dialog.getByRole("button",{name:"Confirm attendance",exact:true}).click();
    await expect(dialog).not.toBeVisible();expect(savedReason).toBe("Confirmed together in voice");
    await group.getByRole("button",{name:"Bench Manual Hero",exact:true}).click();
    await expect(page.getByRole("region",{name:"Bench",exact:true})).toContainText("Manual Hero");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }finally{
    await db.$executeRawUnsafe('ALTER TABLE "ForeverRaidRosterPublication" DISABLE TRIGGER USER');
    try{await db.foreverRaidRosterPublication.delete({where:{id:publication.id}});}finally{await db.$executeRawUnsafe('ALTER TABLE "ForeverRaidRosterPublication" ENABLE TRIGGER USER');}
  }
});

test("Finishing a raid offers next week's date and a clear invitation flow", async ({ page, context }) => {
  test.setTimeout(120000);
  const baseline = {
    requestKey: randomUUID(), requestHash: "a".repeat(64), organizerId: memberIds[0], audience: discordIds,
    game: "forever", eventType: "raid", title: "Synthetic weekly raid", raidName: "Barrow Deeps",
    region: "EU", faction: "Alliance", ruleset: "PvP", description: "Synthetic next-run browser fixture",
    leaderName: "DJ", assistantName: "Psy", capacity: 10, roleCaps: { tank: 2, healer: 2, damage: 6 },
    admission: "open", reserveLimit: 0, allowDuplicates: false, hardReserves: [],
  };
  const source = await db.foreverRaidEvent.create({ data: {
    ...baseline, startsAt: new Date(Date.now() - 7200000), endsAt: new Date(),
    signupClosesAt: new Date(Date.now() - 8100000), reservesCloseAt: new Date(Date.now() - 9000000),
  } });
  let result: ResultView = {
    version: 0, eventVersion: source.version, draft: null, published: null, status: "draft",
    publishedVersion: 0, deliveredVersion: 0, discordUrl: null, archiveDone: false, configured: true,
  };
  const fields = { outcome: "full_clear" as const, completedAt: new Date().toISOString(), finalBoss: "Final guardian", recap: "Clean synthetic run", logsUrl: "", hasScreenshot: true };
  const picture = await readFile("public/images/wow-forever-logo.png");
  await page.route(`**/api/raids/${source.id}/result/image**`, (route) => route.fulfill({ contentType: "image/png", body: picture }));
  await page.route(`**/api/raids/${source.id}/result`, async (route): Promise<void> => {
    if (route.request().method() === "POST") {
      if (route.request().headers()["content-type"]?.includes("application/json")) {
        const event = await db.foreverRaidEvent.update({ where: { id: source.id }, data: { status: "finished", version: { increment: 1 } } });
        result = { ...result, version: 2, eventVersion: event.version, published: fields, publishedVersion: 2, deliveredVersion: 2, status: "sent", archiveDone: true };
      } else result = { ...result, version: 1, draft: fields };
    }
    await route.fulfill({ json: result });
  });
  const defaultStart = nextWeeklyRaidStart(source.startsAt.toISOString(), source.region);
  let followup: FollowupView = { available: true, defaultLocalStart: defaultStart, eligiblePlayers: 3, run: null };
  let failedReads = 1;
  let submissions = 0;
  await page.route(`**/api/raids/${source.id}/followup`, async (route): Promise<void> => {
    if (route.request().method() === "GET" && failedReads-- > 0) {
      await route.fulfill({ status: 503, json: { error: "Synthetic next-run status outage" } });
      return;
    }
    if (route.request().method() === "POST") {
      const body = z.object({ operation: z.literal("create"), input: followupRequestSchema }).parse(route.request().postDataJSON());
      submissions++;
      expect(body.input.sourceVersion).toBe(result.eventVersion);
      expect(body.input.confirmInvites).toBe(true);
      const startsAt = resolveStart(body.input.localStart, "EU");
      const target = await db.foreverRaidEvent.create({ data: {
        ...baseline, requestKey: randomUUID(), title: body.input.title, startsAt,
        endsAt: new Date(startsAt.getTime() + 7200000),
        signupClosesAt: new Date(startsAt.getTime() - 900000), reservesCloseAt: new Date(startsAt.getTime() - 1800000),
      } });
      followup = { ...followup, run: {
        id: randomUUID(), eventId: target.id, title: body.input.title, localStart: body.input.localStart, publication: "sent",
        recipients: [
          { id: randomUUID(), name: "Weekly Tank", state: "pending", delivery: "sent" },
          { id: randomUUID(), name: "Weekly Healer", state: "signed_up", delivery: "sent" },
          { id: randomUUID(), name: "Weekly Damage", state: "pending", delivery: "skipped" },
        ],
      } };
    }
    await route.fulfill({ json: followup });
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(context);
  await page.goto(`/raids/${source.id}`);
  const resultPanel = page.locator(".raid-result");
  await resultPanel.getByRole("button", { name: "Finish raid", exact: true }).click();
  await resultPanel.getByLabel(/^Final boss/).fill("Final guardian");
  await resultPanel.locator('input[type="file"]').setInputFiles({ name: "synthetic-result.png", mimeType: "image/png", buffer: picture });
  await resultPanel.getByRole("button", { name: "Preview result", exact: true }).click();
  await resultPanel.getByRole("checkbox", { name: /^I confirm the final boss was killed/ }).check();
  await resultPanel.getByRole("button", { name: "Publish clear & finish raid", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/raids/${source.id}#raid-followup$`));
  await expect(page.getByText("Synthetic next-run status outage")).toBeVisible();
  await page.getByRole("button", { name: "Reload status", exact: true }).click();
  const panel = page.locator("#raid-followup");
  await expect(panel.getByRole("heading", { name: "Run it again next week?" })).toBeInViewport();
  const date = panel.getByLabel(/Date and time/);
  await expect(date).toHaveValue(defaultStart);
  const post = panel.getByRole("button", { name: "Post raid & invite roster", exact: true });
  await expect(post).toBeDisabled();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await panel.screenshot({ path: `artifacts/raid-followup-form-${width}.png` });
  }
  await panel.getByLabel("Raid title", { exact: true }).fill("Next weekly semi-hardcore raid");
  await date.fill(`${defaultStart.slice(0, 10)}T20:00`);
  await panel.getByRole("checkbox", { name: /Post this raid and invite 3 previous raiders/ }).check();
  await post.click();
  await expect(panel.getByText("Next run scheduled.", { exact: true })).toBeVisible();
  await expect(panel.getByText("Signed up", { exact: true })).toBeVisible();
  await expect(panel.getByText("Private invitations disabled", { exact: true })).toBeVisible();
  expect(submissions).toBe(1);
  await panel.screenshot({ path: "artifacts/raid-followup-status-mobile.png" });
  await panel.getByRole("link", { name: "Open next raid", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Next weekly semi-hardcore raid");
  expect(errors).toEqual([]);
});

for (const admission of ["automatic", "open"] as const)
  test(`TBC raid selection loads loot, role SR limits and host HR; signup leads to the member's SR list (${admission})`, async ({
    page,
    context,
  }) => {
    test.setTimeout(120000);
    const id = await stageCatalog(
      {
        ...tbcRaidCatalogFixture,
        raidName: "Black Temple",
        sourcePatch: `role-sr-browser-test-${admission}`,
      },
      staffId,
      db,
    );
    await reviewCatalog(
      id,
      staffId,
      "published",
      "Synthetic browser fixture only",
      db,
    );
    await signIn(context);
    const character = await page.request.post("/api/community/characters", {
      headers: { Origin: origin },
      data: {
        game: "tbc",
        realm: "Spineshatter",
        name: admission === "open" ? "Openhero" : "Srtester",
        className: "Warrior",
        specialization: "Fury",
        region: "EU",
        faction: "Alliance",
        ruleset: "PvP",
      },
    });
    expect(character.status()).toBe(201);
    await page.goto("/raids/new");
    await page.getByLabel("Game edition", { exact: true }).selectOption("tbc");
    await page
      .getByLabel("Raid preset", { exact: true })
      .selectOption("Black Temple");
    await expect(page.getByLabel("Loot catalog", { exact: true })).toHaveValue(
      id,
    );
    await page.getByLabel("Tank SR", { exact: true }).fill("3");
    await page.getByLabel("Healer SR", { exact: true }).fill("2");
    await page.getByLabel("DPS SR", { exact: true }).fill("1");
    await page.getByLabel("Admission", { exact: true }).selectOption(admission);
    await page
      .getByLabel("Search hard-reserve loot", { exact: true })
      .fill("hard");
    await page.getByLabel("Synthetic hard reserve", { exact: true }).check();
    await page
      .getByLabel("Title", { exact: true })
      .fill("TBC SR browser regression");
    await page.getByLabel("Realm", { exact: true }).fill("Spineshatter");
    await page.getByLabel(/Starts \(Central/).fill("2035-11-05T19:00");
    await smokeScreen(page, "tbc-role-sr-create");
    await page
      .getByRole("button", { name: "Create event", exact: true })
      .click();
    await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
    await chooseArtwork(
      page,
      "Character",
      admission === "open" ? "Openhero" : "Srtester",
    );
    await page.getByLabel(/I accept this event/).check();
    await page
      .getByRole("button", { name: "Join roster", exact: true })
      .click();
    await expect(page.locator(".raid-sr-count")).toHaveText("0/1 selected");
    await page
      .getByRole("button", { name: "Reserve Synthetic blade", exact: true })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Reserve Synthetic hard reserve",
        exact: true,
      }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "Save reserves", exact: true })
      .click();
    await expect(
      page.getByText("Soft reserves saved.", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("link", { name: "Back to event", exact: true })
      .click();
    await expect(page.locator(".raid-visual-roster")).toContainText(
      "Synthetic blade",
    );
    await smokeScreen(page, "tbc-role-sr-member");
    const eventId = page.url().split("/").pop()!;
    const record = await db.foreverRaidEvent.findUniqueOrThrow({
      where: { id: eventId },
      include: { signups: true },
    });
    expect(record.reserveLimits).toEqual({ tank: 3, healer: 2, damage: 1 });
    expect(record.hardReserves).toEqual([900002]);
    expect(record.signups[0].reserves).toEqual([900001]);
    expect(record.signups[0].status).toBe(
      admission === "open" ? "registered" : "accepted",
    );
    if (admission === "open") {
      await expect(page.locator(".raid-roster-waiting")).toContainText(
        "Signed up",
      );
      await expect(
        page.getByRole("region", { name: "Pending signups" }),
      ).toHaveCount(0);
      await page
        .getByRole("button", { name: "Accept Openhero", exact: true })
        .click();
      await expect(page.getByRole("region", { name: "Group 1" })).toContainText(
        "Openhero",
      );
      await expect(
        page.getByRole("region", { name: "Open signups" }),
      ).toHaveCount(0);
    } else {
      await page.setViewportSize({ width: 1440, height: 900 });
      const handle = page.getByRole("button", {
        name: "Move Srtester",
        exact: true,
      });
      await handle.dragTo(page.getByRole("region", { name: "Group 2" }));
      await expect(page.getByRole("region", { name: "Group 2" })).toContainText(
        "Srtester",
      );
      await page.locator(".raid-move-select:not([disabled])").selectOption("0");
      await expect(page.getByRole("region", { name: "Group 1" })).toContainText(
        "Srtester",
      );
    }
  });
test("Preview editor saves existing event and loot settings without replacing participation or its Discord post", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await signIn(context);
  const characterResponse = await page.request.post(
    "/api/community/characters",
    {
      headers: { Origin: origin },
      data: {
        game: "forever",
        realm: "",
        name: "Editor Hero",
        className: "Warrior",
        specialization: "Fury",
        region: "EU",
        faction: "Alliance",
        ruleset: "PvP",
      },
    },
  );
  expect(characterResponse.status()).toBe(201);
  const character = z
    .object({ character: z.object({ id: z.string() }) })
    .parse(await characterResponse.json()).character;
  const createResponse = await page.request.post("/api/raids", {
    headers: { Origin: origin },
    data: {
      requestKey: randomUUID(),
      game: "forever",
      realm: "",
      eventType: "raid",
      title: "Existing editable event",
      raidName: raidCatalogFixture.raidName,
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
      localStart: "2035-11-05T19:00",
      durationMinutes: 180,
      signupMinutesBefore: 15,
      reserveMinutesBefore: 15,
      capacity: 20,
      roleCaps: { tank: 2, healer: 4, damage: 14 },
      admission: "automatic",
      description: "Original event description",
      catalogId,
      reserveLimit: 1,
      reserveLimits: { tank: 1, healer: 1, damage: 1 },
      allowDuplicates: false,
      hardReserves: [],
    },
  });
  expect(createResponse.status()).toBe(201);
  const eventId = z
    .object({ id: z.string() })
    .parse(await createResponse.json()).id;
  const signup = await page.request.post(`/api/raids/${eventId}`, {
    headers: { Origin: origin },
    data: {
      operation: "signup",
      input: {
        acknowledge: true,
        characterId: character.id,
        specialization: "Fury",
        role: "damage",
      },
    },
  });
  expect(signup.status()).toBe(200);
  const reserveResponse = await page.request.post(`/api/raids/${eventId}`, {
    headers: { Origin: origin },
    data: { operation: "reserves", input: { itemIds: [900001] } },
  });
  expect(reserveResponse.status()).toBe(200);
  const before = await db.foreverRaidEvent.findUniqueOrThrow({
    where: { id: eventId },
    include: { signups: true, discordPost: true },
  });
  if (before.discordPost)
    await db.foreverRaidDiscordPost.update({
      where: { eventId },
      data: {
        messageId: "1556000000000000199",
        status: "sent",
        deliveredVersion: before.version,
        approvedAt: new Date(),
        approvedBy: discordIds[0],
      },
    });
  await page.goto(`/raids/${eventId}`);
  await page.getByRole("button", { name: "Edit event", exact: true }).click();
  const editor = page.getByRole("region", { name: "Edit event", exact: true });
  await expect(editor.getByLabel("Title", { exact: true })).toHaveValue(
    "Existing editable event",
  );
  await expect(editor.getByLabel(/Starts \(Central/)).toHaveValue(
    "2035-11-05T19:00",
  );
  await expect(editor.getByLabel("DPS SR", { exact: true })).toHaveValue("1");
  await expect(
    editor.getByLabel("Discord channel", { exact: true }),
  ).toHaveCount(0);
  await editor
    .getByLabel("Title", { exact: true })
    .fill("Updated event from preview");
  await editor.getByLabel("Admission", { exact: true }).selectOption("open");
  await editor.getByLabel("Tank SR", { exact: true }).fill("4");
  await editor.getByLabel("Healer SR", { exact: true }).fill("4");
  await editor.getByLabel("DPS SR", { exact: true }).fill("3");
  await editor.getByLabel("Duration (minutes)", { exact: true }).fill("240");
  await editor.getByLabel(/Starts \(Central/).fill("2035-11-06T20:00");
  await editor
    .getByLabel("Details", { exact: true })
    .fill("Updated organiser description");
  await editor
    .getByLabel("Search hard-reserve loot", { exact: true })
    .fill("hard");
  await editor.getByLabel("Synthetic hard reserve", { exact: true }).check();
  await smokeScreen(page, "event-preview-editor");
  const saveRequest = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname === `/api/raids/${eventId}`,
  );
  await editor
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  const editPayload: unknown = (await saveRequest).postDataJSON();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Updated event from preview",
  );
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".raid-policy-review")).toBeVisible();
  const history = page.getByRole("region", {
    name: "Change history",
    exact: true,
  });
  await expect(history).toContainText("Signup mode");
  await expect(history).toContainText("Hard reserves");
  await history.locator("summary").first().click();
  await expect(history).toContainText("Updated event from preview");
  await expect(history).toContainText("Synthetic hard reserve");
  await expect(history.locator("time")).toContainText(/\d\d:\d\d/);
  const after = await db.foreverRaidEvent.findUniqueOrThrow({
    where: { id: eventId },
    include: { signups: true, discordPost: true },
  });
  expect(after.admission).toBe("open");
  expect(after.reserveLimits).toEqual({ tank: 4, healer: 4, damage: 3 });
  expect(after.hardReserves).toEqual([900002]);
  expect(after.signups[0].id).toBe(before.signups[0].id);
  expect(after.signups[0].status).toBe("accepted");
  expect(after.signups[0].reserves).toEqual([900001]);
  expect(after.requestHash).toBe(before.requestHash);
  if (before.discordPost) {
    expect(after.discordPost?.messageId).toBe("1556000000000000199");
    expect(after.discordPost?.channelId).toBe(before.discordPost.channelId);
    expect(after.discordPost?.approvedAt).toBeNull();
    expect(after.discordPost?.desiredVersion).toBe(after.version);
  }
  await page
    .getByLabel(
      "I have reviewed and accept the updated event and loot rules.",
      { exact: true },
    )
    .check();
  await page
    .getByRole("button", { name: "Acknowledge updated rules", exact: true })
    .click();
  await expect(page.locator(".raid-policy-review")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit event", exact: true }).click();
  await editor
    .getByLabel("Search hard-reserve loot", { exact: true })
    .fill("blade");
  await editor.getByLabel("Synthetic blade", { exact: true }).check();
  await editor
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(editor.getByRole("alert")).toContainText(
    "existing soft reserve conflicts",
  );
  await expect(
    editor.getByRole("button", { name: "Save changes", exact: true }),
  ).toBeEnabled();
  await editor
    .getByRole("button", { name: "Discard changes", exact: true })
    .click();
  const outsider = await context.browser()!.newContext();
  try {
    await signIn(outsider, 1);
    const response = await outsider.request.post(`/api/raids/${eventId}`, {
      headers: { Origin: origin },
      data: editPayload,
    });
    expect(response.status()).toBe(403);
    const otherPage = await outsider.newPage();
    await otherPage.goto(`/raids/${eventId}`);
    await expect(
      otherPage.getByRole("button", { name: "Edit event", exact: true }),
    ).toHaveCount(0);
  } finally {
    await outsider.close();
  }
  await smokeScreen(page, "edited-event-preview");
});
test("Community channel selection requires explicit confirmation and shows roster visibility on desktop and mobile", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.FOREVER_RAIDS_E2E_DISCORD !== "true",
    "Synthetic Discord destination tests are opt-in.",
  );
  await signIn(context);
  await page.goto("/raids/new");
  await page.getByLabel("Game edition", { exact: true }).selectOption("tbc");
  await page
    .getByLabel("Raid preset", { exact: true })
    .selectOption("Karazhan");
  await page
    .getByLabel("Title", { exact: true })
    .fill("Shared KFC TBC feedback experiment");
  await page.getByLabel("Realm", { exact: true }).fill("Spineshatter");
  await page.getByLabel(/Starts \(Central/).fill("2035-11-05T19:00");
  const picker = page.getByLabel("Discord channel", { exact: true });
  await expect(picker).toHaveValue("");
  await page.getByLabel("Find a channel", { exact: true }).fill("KFC");
  await expect(picker.locator("option")).toHaveCount(2);
  await picker.selectOption("1556000000000000073");
  const confirmation = page.getByLabel(
    /I confirm this event and its character roster/,
  );
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toHaveAttribute("required", "");
  await smokeScreen(page, "community-channel-confirmation");
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/new$/);
  expect(
    await db.foreverRaidEvent.count({
      where: { title: "Shared KFC TBC feedback experiment" },
    }),
  ).toBe(0);
  await confirmation.check();
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
  const id = page.url().split("/").pop()!;
  const record = await db.foreverRaidDiscordPost.findUniqueOrThrow({
    where: { eventId: id },
  });
  expect(record.guildId).toBe("1411533815356194968");
  expect(record.channelId).toBe("1556000000000000073");
  expect(record.visibility).toBe("community");
  expect(record.confirmedAt).not.toBeNull();
  expect(record.messageId).toBeNull();
  expect(record.status).toBe("pending");
  const added = await page.request.post("/api/community/characters", {
    headers: { Origin: origin },
    data: {
      game: "tbc",
      realm: "spineshatter",
      name: "Feedback",
      className: "Warrior",
      specialization: "Fury",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
    },
  });
  expect(added.status()).toBe(201);
  await page.reload();
  await expect(
    page.getByLabel(
      /My character name, specialization, role, availability and reserves will be visible/,
    ),
  ).toBeVisible();
  await smokeScreen(page, "community-roster-visibility");
});
test("Create, join, reserve, bench and lock a Forever raid on desktop and mobile", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(120000);
  await signIn(context);
  await page.goto("/account/characters");
  await page
    .getByLabel("Full character name", { exact: true })
    .fill("Dimitar Jilanovw");
  await chooseArtwork(page, "Specialization", "Fury");
  await expect(
    page.getByLabel("Character ruleset", { exact: true }),
  ).toHaveValue("PvP");
  await page
    .getByRole("button", { name: "Add character", exact: true })
    .click();
  await expect(
    page.getByText("Dimitar Jilanovw", { exact: true }),
  ).toBeVisible();
  await page.goto("/raids/new");
  await page
    .getByLabel("Title", { exact: true })
    .fill("Private Forever browser test");
  await page
    .getByLabel("Loot catalog", { exact: true })
    .selectOption(catalogId);
  await expect(
    page.getByLabel("Character ruleset", { exact: true }),
  ).toHaveValue("PvP");
  await page.getByLabel(/Starts \(Central/).fill("2035-11-05T19:00");
  await page.getByLabel("Capacity", { exact: true }).fill("1");
  await page.getByLabel("Tanks", { exact: true }).fill("0");
  await page.getByLabel("Healer target", { exact: true }).fill("0");
  await page.getByLabel("Damage", { exact: true }).fill("1");
  await page.getByLabel("Synthetic hard reserve", { exact: true }).check();
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
  const eventId = page.url().split("/").pop()!;
  await page.getByLabel(/I accept this event/).check();
  await page.getByRole("button", { name: "Join roster", exact: true }).click();
  await expect(
    page
      .locator(".raid-reserve-character")
      .getByText("Dimitar Jilanovw", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Reserve Synthetic blade", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save reserves", exact: true })
    .click();
  await expect(
    page.getByText("Soft reserves saved.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Back to event", exact: true }).click();
  await expect(
    page
      .locator(".raid-visual-roster")
      .getByText("Synthetic blade", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".raid-visual-roster")).toContainText("Fury");
  await chooseArtwork(page, "Specialization", "Protection");
  await expect(
    page
      .getByRole("group", { name: "Role", exact: true })
      .getByRole("radio", { name: "Tank", exact: true }),
  ).toBeChecked();
  await chooseArtwork(page, "Role", "Damage");
  await expect(
    page
      .getByRole("group", { name: "Specialization", exact: true })
      .getByRole("radio", { name: "Protection", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByText(
      "Changing character or specialization clears your soft reserves.",
      { exact: true },
    ),
  ).toBeVisible();
  await chooseArtwork(page, "Specialization", "Arms");
  await expect(
    page
      .getByRole("group", { name: "Role", exact: true })
      .getByRole("radio", { name: "Damage", exact: true }),
  ).toBeChecked();
  await page.getByLabel(/I accept this event/).check();
  await page
    .getByRole("button", { name: "Update signup", exact: true })
    .click();
  await expect(page.locator(".raid-reserve-character")).toContainText("Arms");
  await expect(page.locator(".raid-sr-count")).toHaveText("0/2 selected");
  await page
    .getByRole("button", { name: "Reserve Synthetic blade", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save reserves", exact: true })
    .click();
  await expect(
    page.getByText("Soft reserves saved.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Reserve Synthetic hard reserve",
      exact: true,
    }),
  ).toBeDisabled();
  await page.getByRole("link", { name: "Back to event", exact: true }).click();
  await expect(
    page
      .locator(".raid-visual-roster")
      .getByText("Synthetic blade", { exact: true }),
  ).toBeVisible();
  const second = await browser.newContext();
  try {
    await signIn(second, 1);
    const character = await second.request.post(
      `${origin}/api/community/characters`,
      {
        headers: { Origin: origin },
        data: {
          name: "Browsertwo",
          className: "Warrior",
          specialization: "Arms",
          region: "EU",
          faction: "Alliance",
          ruleset: "PvP",
        },
      },
    );
    expect(character.status()).toBe(201);
    const body: { character: { id: string } } = await character.json();
    const signup = await second.request.post(`${origin}/api/raids/${eventId}`, {
      headers: { Origin: origin },
      data: {
        operation: "signup",
        input: {
          characterId: body.character.id,
          specialization: "Arms",
          role: "damage",
          acknowledge: true,
        },
      },
    });
    expect(signup.status()).toBe(200);
  } finally {
    await second.close();
  }
  await page
    .getByRole("button", { name: "Refresh roster", exact: true })
    .click();
  await expect(page.getByText("Browsertwo", { exact: true })).toBeVisible();
  await expect(page.locator(".raid-visual-roster")).toContainText("Arms");
  for (const width of [1440, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `artifacts/raids-${width}.png`,
      fullPage: true,
    });
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  page.once("dialog", (dialog) => void dialog.accept());
  await openEventManagement(page);
  await page
    .getByRole("button", { name: "Lock roster & reserves", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Download locked JSON", exact: true }),
  ).toBeVisible();
  const exportResponse = await page.request.get(`/api/raids/${eventId}/export`);
  expect(exportResponse.status()).toBe(200);
  const exported: {
    payload: {
      roster: { character: { name: string; specialization: string } }[];
    };
    checksum: string;
  } = await exportResponse.json();
  expect(exported.payload.roster.map((row) => row.character.name)).toEqual([
    "Dimitar Jilanovw",
  ]);
  expect(jsonChecksum(exported.payload)).toBe(exported.checksum);
  expect(exported.payload.roster[0].character.specialization).toBe("Arms");
  await expect(
    page.getByText("Signups closed.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Soft reserves closed.", { exact: true }),
  ).toBeVisible();
});
test("Onyxia SoftRes shows tier tokens, the correct head and direct organizer HR controls", async ({ page, context }) => {
  test.setTimeout(120000);
  await signIn(context);
  const service = raidService(db);
  const member = await db.foreverMember.findUniqueOrThrow({ where: { id: memberIds[0] } });
  const raw = JSON.parse(await readFile("content/raid-catalogs/forever/onyxias-lair.json", "utf8")) as Record<string, unknown>;
  const lootId = await stageCatalog({ ...raw, sourcePatch: `browser-onyxia-${randomUUID()}` }, staffId, db);
  await reviewCatalog(lootId, staffId, "published", "Isolated Onyxia browser regression", db);
  const eventId = await service.create(member, { requestKey: randomUUID(), game: "forever", realm: "", eventType: "raid", title: "Synthetic Onyxia reserves", raidName: "Onyxia's Lair", region: "EU", faction: "Alliance", ruleset: "PvP", localStart: "2035-11-05T19:00", durationMinutes: 120, signupMinutesBefore: 15, reserveMinutesBefore: 15, capacity: 40, roleCaps: { tank: 4, healer: 10, damage: 26 }, admission: "open", description: "Synthetic Onyxia loot browser fixture", catalogId: lootId, reserveLimit: 3, allowDuplicates: false, hardReserves: [] });
  const character = await service.addCharacter(member, { name: "Onyxia Browser", game: "forever", realm: "", className: "Warrior", specialization: "Fury", region: "EU", faction: "Alliance", ruleset: "PvP" });
  await service.signup(member, eventId, { characterId: character.id, specialization: "Fury", role: "damage", acknowledge: true });
  const apiView = await page.request.get(`/api/raids/${eventId}`);
  expect(apiView.status(), await apiView.text()).toBe(200);
  const response = await page.goto(`/raids/${eventId}/reserves`);
  expect(response?.status()).toBe(200);
  const hr = page.getByRole("button", { name: "Manage hard reserves", exact: true });
  await expect(hr).toBeVisible();
  const headCard = page.locator(".raid-loot-grid > li").filter({ has: page.getByRole("button", { name: "Reserve Head of Onyxia", exact: true }) });
  await expect(headCard).toHaveCount(1);
  await headCard.getByRole("button", { name: "Inspect Head of Onyxia", exact: true }).click();
  const inspection = page.getByRole("dialog", { name: "Item details", exact: true });
  await expect(inspection.locator('a[href*="item=18423"]')).toBeVisible();
  await expect(inspection.locator('a[href*="item=18422"]')).toHaveCount(0);
  await inspection.getByRole("button", { name: "Close item details", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reserve Corrupted Helm of the Harbinger", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Reserve Corrupted Helm of the Warden", exact: true })).toBeDisabled();
  await hr.click();
  const editor = page.getByRole("dialog", { name: "Manage hard reserves", exact: true });
  const head = editor.getByRole("checkbox", { name: /Head of Onyxia/ });
  await head.check();
  await editor.getByRole("button", { name: "Save hard reserves", exact: true }).click();
  await expect(editor).not.toBeVisible();
  await expect(headCard.getByRole("button", { name: "Reserve Head of Onyxia", exact: true })).toBeDisabled();
  expect((await service.get(member, eventId)).hardReserves).toEqual([18423]);
  await page.setViewportSize({ width: 390, height: 844 });
  await hr.click();
  await expect(head).toBeChecked();
  await editor.screenshot({ path: "artifacts/onyxia-hard-reserve-mobile.png" });
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze()).violations).toEqual([]);
  await head.uncheck();
  await editor.getByRole("button", { name: "Save hard reserves", exact: true }).click();
  await expect(editor).not.toBeVisible();
  const review = page.getByRole("region", { name: "Review loot rules to choose your items", exact: true });
  await review.getByRole("checkbox").check();
  await review.getByRole("button", { name: "Accept rules and choose loot", exact: true }).click();
  await expect(review).not.toBeVisible();
  await headCard.getByRole("button", { name: "Reserve Head of Onyxia", exact: true }).click();
  await expect(hr).toBeDisabled();
  await page.getByRole("button", { name: "Save reserves", exact: true }).click();
  await expect(hr).toBeEnabled();
  await hr.click();
  await expect(head).toBeDisabled();
  await expect(editor).toContainText("Already soft-reserved");
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await smokeScreen(page, "onyxia-reserves-mobile");
  await signIn(context, 1);
  await page.reload();
  await expect(hr).toHaveCount(0);
});
test("Barrow SoftRes uses role defaults, real icons and reusable player award controls", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await signIn(context);
  const service = raidService(db);
  const raw: unknown = JSON.parse(
    await readFile("content/raid-catalogs/forever/barrow-deeps.json", "utf8"),
  );
  const bundle = z.record(z.string(), z.unknown()).parse(raw);
  const barrowId = await stageCatalog(
    { ...bundle, sourcePatch: `browser-barrow-${randomUUID()}` },
    staffId,
    db,
  );
  await reviewCatalog(
    barrowId,
    staffId,
    "published",
    "Isolated Barrow browser test",
    db,
  );
  await page.goto("/raids/new");
  await page
    .getByLabel("Raid preset", { exact: true })
    .selectOption("Barrow Deeps");
  await page.getByLabel("Loot catalog", { exact: true }).selectOption(barrowId);
  await expect(page.getByLabel("Tank SR", { exact: true })).toHaveValue("3");
  await expect(page.getByLabel("Healer SR", { exact: true })).toHaveValue("3");
  await expect(page.getByLabel("DPS SR", { exact: true })).toHaveValue("2");
  await expect(page.getByLabel("Leader SR", { exact: true })).toHaveValue("3");
  const automaticBonus = page.getByLabel("Automatically grant the consuming bonus (+1 SR) to everyone", { exact: true });
  await expect(automaticBonus).not.toBeChecked();
  await expect(
    page.getByText("This loot list is incomplete.", { exact: false }),
  ).toBeVisible();
  await page
    .getByLabel("Title", { exact: true })
    .fill("Synthetic Barrow loot awards");
  await page.getByLabel(/Starts \(Central/).fill("2035-11-05T19:00");
  await page.getByLabel("Admission", { exact: true }).selectOption("open");
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
  const eventId = page.url().split("/").pop()!;
  const member = await db.foreverMember.findUniqueOrThrow({
    where: { id: memberIds[0] },
  });
  const character = await service.addCharacter(member, {
    name: "Barrow Browser",
    game: "forever",
    realm: "",
    className: "Warrior",
    specialization: "Fury",
    region: "EU",
    faction: "Alliance",
    ruleset: "PvP",
  });
  await service.signup(member, eventId, {
    characterId: character.id,
    specialization: "Fury",
    role: "damage",
    acknowledge: true,
  });
  let event = await service.get(member, eventId);
  const mine = event.signups.find((signup) => signup.isMine)!;
  await service.manage(member, eventId, {
    action: "admit",
    signupId: mine.id,
    status: "accepted",
    version: event.version,
  });
  await page.reload();
  const awardsButton = page.getByRole("button", {
    name: "Manage SR awards for Barrow Browser",
    exact: true,
  });
  await awardsButton.click();
  const dialog = page.getByRole("dialog", {
    name: "SR awards · Barrow Browser",
  });
  await expect(
    dialog.getByText("Total allowance: 3 SR", { exact: true }),
  ).toBeVisible();
  await dialog.getByLabel("Consuming (+1 SR)", { exact: true }).check();
  await dialog.getByLabel("Extra bonus SR", { exact: true }).fill("1");
  await dialog
    .getByLabel("Bonus reason", { exact: true })
    .fill("Raid preparation");
  await expect(
    dialog.getByText("Total allowance: 5 SR", { exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Save SR awards", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(awardsButton).toBeEnabled();
  await awardsButton.click();
  await expect(
    dialog.getByLabel("Consuming (+1 SR)", { exact: true }),
  ).toBeChecked();
  await expect(
    dialog.getByLabel("Extra bonus SR", { exact: true }),
  ).toHaveValue("1");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.goto(`/raids/${eventId}/reserves`);
  await expect(
    page.getByText("Known drops so far · 21 items.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Your allowance: 5 SR/)).toBeVisible();
  const itemIcon = page
    .locator('img[src*="/images/raids/items/forever/"]')
    .first();
  await expect(itemIcon).toBeVisible();
  expect(
    await itemIcon.evaluate(
      (image) => (image as HTMLImageElement).naturalWidth,
    ),
  ).toBe(56);
  await page.goto(`/raids/${eventId}`);
  await page.getByRole("button", { name: "Edit event", exact: true }).click();
  const editor = page.getByRole("region", { name: "Edit event", exact: true });
  await editor.getByLabel("Automatically grant the consuming bonus (+1 SR) to everyone", { exact: true }).check();
  await editor.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(editor).not.toBeVisible();
  event = await service.get(member, eventId);
  expect(event.reserveLimits?.autoConsumables).toBe(true);
  await awardsButton.click();
  await expect(dialog.getByLabel("Consuming (+1 SR)", { exact: true })).toBeChecked();
  await expect(dialog.getByLabel("Consuming (+1 SR)", { exact: true })).toBeDisabled();
  await expect(dialog.getByText("Total allowance: 5 SR", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.goto(`/raids/${eventId}/reserves`);
  await page.setViewportSize({ width: 390, height: 844 });
  const add = page.getByRole("button", {
    name: "Reserve Eskhandar's Pelt",
    exact: true,
  });
  await expect(add).toBeDisabled();
  const review = page.getByRole("region", { name: "Review loot rules to choose your items", exact: true });
  await expect(review).toBeVisible();
  await expect(page.locator(".raid-reserve-mobile-save")).toHaveCount(0);
  const acceptRules = review.getByRole("button", { name: "Accept rules and choose loot", exact: true });
  await expect(acceptRules).toBeDisabled();
  await review.screenshot({ path: "artifacts/softres-inline-review-mobile.png" });
  await review.getByLabel("I have read and accept these loot rules.", { exact: true }).check();
  await db.foreverRaidEvent.update({ where: { id: eventId }, data: { description: "Updated preparation and loot rules for the isolated review test", version: { increment: 1 } } });
  await acceptRules.click();
  await expect(review.getByRole("alert")).toContainText("Event rules changed again");
  await expect(add).toBeDisabled();
  await review.getByRole("button", { name: "Reload current rules", exact: true }).click();
  await expect(review.getByLabel("I have read and accept these loot rules.", { exact: true })).not.toBeChecked();
  await review.getByLabel("I have read and accept these loot rules.", { exact: true }).check();
  await acceptRules.click();
  await expect(review).not.toBeVisible();
  await expect(add).toBeEnabled();
  await expect(page.locator(".raid-reserve-mobile-save")).toBeVisible();
  event = await service.get(member, eventId);
  expect(event.signups.find((signup) => signup.isMine)?.needsAcknowledgement).toBe(false);
  await page.getByRole("button", { name: "Inspect Eskhandar's Pelt", exact: true }).click();
  const itemDetails = page.getByRole("dialog", { name: "Item details", exact: true });
  await expect(itemDetails).not.toContainText("Item stats have not been imported");
  await expect(itemDetails).toContainText("Requires Level");
  await itemDetails.screenshot({ path: "artifacts/softres-forever-item-stats-mobile.png" });
  await itemDetails.getByRole("button", { name: "Close item details", exact: true }).click();
  await add.click();
  await page
    .getByRole("button", { name: "Save reserves", exact: true })
    .click();
  await expect(
    page.getByText("Soft reserves saved.", { exact: false }),
  ).toBeVisible();
  event = await service.get(member, eventId);
  expect(event.signups[0].reserves).toEqual([18204]);
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await smokeScreen(page, "barrow-softres-mobile");
});
test("Dedicated TBC loot UX: real icons, accessible stats, category HR, competition and mobile saving", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await signIn(context);
  const raw: unknown = JSON.parse(
    await readFile("content/raid-catalogs/tbc/black-temple.json", "utf8"),
  );
  const bundle = z.record(z.string(), z.unknown()).parse(raw);
  const lootCatalogId = await stageCatalog(
    { ...bundle, sourcePatch: `browser-loot-ux-${randomUUID()}` },
    staffId,
    db,
  );
  await reviewCatalog(
    lootCatalogId,
    staffId,
    "published",
    "Local UX fixture with reviewed TBC item facts",
    db,
  );
  const characterResponse = await page.request.post(
    "/api/community/characters",
    {
      headers: { Origin: origin },
      data: {
        game: "tbc",
        realm: "spineshatter",
        name: "Lootbrowser",
        className: "Warrior",
        specialization: "Fury",
        region: "EU",
        faction: "Alliance",
        ruleset: "PvP",
      },
    },
  );
  expect(characterResponse.status()).toBe(201);
  await page.goto("/raids/new");
  await page.getByLabel("Game edition", { exact: true }).selectOption("tbc");
  await page
    .getByLabel("Raid preset", { exact: true })
    .selectOption("Black Temple");
  await page
    .getByLabel("Loot catalog", { exact: true })
    .selectOption(lootCatalogId);
  await expect(
    page.getByRole("checkbox", {
      name: "HR recipes, plans & profession books",
      exact: true,
    }),
  ).toBeEnabled();
  await page
    .getByRole("checkbox", {
      name: "HR recipes, plans & profession books",
      exact: true,
    })
    .check();
  await page
    .getByRole("checkbox", { name: "HR materials & gems", exact: true })
    .check();
  await expect(
    page.getByRole("checkbox", { name: "HR BoE", exact: true }),
  ).toBeDisabled();
  await page
    .getByLabel("Title", { exact: true })
    .fill("Black Temple loot experience");
  await page.getByLabel("Realm", { exact: true }).fill("Spineshatter");
  await page.getByLabel(/Starts \(Central/).fill("2035-11-05T19:00");
  await page.getByLabel("Admission", { exact: true }).selectOption("open");
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await expect(page).toHaveURL(/\/raids\/[a-z0-9]{20,40}$/);
  const eventId = page.url().split("/").pop()!;
  await chooseArtwork(page, "Character", "Lootbrowser");
  await page.getByLabel(/I accept this event/).check();
  await page.getByRole("button", { name: "Join roster", exact: true }).click();
  await expect(page).toHaveURL(`/raids/${eventId}/reserves`);
  await smokeScreen(page, "softres-tbc-catalog");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .getByRole("searchbox", { name: "Search loot", exact: true })
    .fill("Madness");
  const inspection = page.getByRole("button", {
    name: "Inspect Madness of the Betrayer",
    exact: true,
  });
  await expect(inspection).toBeVisible();
  expect(
    await inspection
      .locator("img")
      .evaluate((node) => (node as HTMLImageElement).naturalWidth),
  ).toBe(56);
  await inspection.hover();
  await expect(page.getByRole("tooltip")).toContainText(
    "Increases attack power by 84",
  );
  const tooltipBounds = await page.getByRole("tooltip").boundingBox();
  expect(tooltipBounds!.x).toBeGreaterThanOrEqual(0);
  expect(tooltipBounds!.x + tooltipBounds!.width).toBeLessThanOrEqual(1440);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(
    page.getByRole("searchbox", { name: "Search loot", exact: true }),
  ).toHaveValue("Madness");
  await inspection.click();
  await expect(
    page.getByRole("dialog", { name: "Item details" }),
  ).toContainText("+20 Hit Rating");
  await page
    .getByRole("button", { name: "Close item details", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Reserve Madness of the Betrayer",
      exact: true,
    })
    .click();
  await expect(page.locator(".raid-reserve-save")).toContainText(
    "Unsaved changes",
  );
  await page
    .getByRole("button", { name: "Discard changes", exact: true })
    .click();
  await expect(page.locator(".raid-sr-count")).toHaveText("0/2 selected");
  await page.setViewportSize({ width: 390, height: 844 });
  await inspection.click();
  await expect(
    page.getByRole("dialog", { name: "Item details" }),
  ).toBeVisible();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", {
      name: "Reserve Madness of the Betrayer",
      exact: true,
    })
    .click();
  await expect(page.locator(".raid-reserve-mobile-save")).toContainText(
    "Unsaved changes",
  );
  await page
    .getByRole("button", { name: "Save reserves", exact: true })
    .click();
  await expect(
    page.getByText("Soft reserves saved.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("1 reservers", { exact: true })).toBeVisible();
  await page.getByText("1 reservers", { exact: true }).click();
  await expect(page.locator(".raid-item-competition")).toContainText(
    "Lootbrowser (you)",
  );
  await page
    .getByRole("button", { name: /Reservations/, exact: false })
    .click();
  await expect(
    page.getByRole("region", { name: "Player reservations" }),
  ).toContainText("Madness of the Betrayer");
  await smokeScreen(page, "softres-reservations");
  await page.getByRole("link", { name: "Back to event", exact: true }).click();
  await expect(page.locator(".raid-roster-waiting")).toContainText(
    "Lootbrowser",
  );
  const event = await db.foreverRaidEvent.findUniqueOrThrow({
    where: { id: eventId },
    include: { signups: true },
  });
  expect(event.signups[0].status).toBe("registered");
  expect(event.signups[0].reserves).toEqual([32505]);
  expect(event.hardReserves).toEqual(expect.arrayContaining([32227]));
});

test("Availability responses are named, release seats, and can rejoin on desktop and mobile", async ({
  page,
  context,
}) => {
  await signIn(context);
  const response = await page.request.post("/api/community/characters", {
    headers: { Origin: origin },
    data: {
      game: "forever",
      realm: "",
      name: "Attendance Hero",
      className: "Warrior",
      specialization: "Fury",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
    },
  });
  expect(response.status()).toBe(201);
  for (const eventType of ["questing", "social"] as const) {
    const created = await page.request.post("/api/raids", {
      headers: { Origin: origin },
      data: {
        requestKey: randomUUID(),
        game: "forever",
        realm: "",
        eventType,
        title: `Availability ${eventType}`,
        raidName:
          eventType === "questing" ? "Elwynn leveling" : "Guild gathering",
        region: "EU",
        faction: "Alliance",
        ruleset: "PvP",
        localStart: "2035-11-05T08:30",
        durationMinutes: 180,
        signupMinutesBefore: 15,
        reserveMinutesBefore: 15,
        capacity: 5,
        roleCaps: eventTypeDefinitions[eventType].roleCaps,
        admission: "open",
        description: "Synthetic availability verification",
        catalogId: null,
        reserveLimit: 0,
        allowDuplicates: false,
        hardReserves: [],
      },
    });
    expect(created.status(), await created.text()).toBe(201);
    const eventId = z.object({ id: z.string() }).parse(await created.json()).id;
    await page.goto(`/raids/${eventId}`);
    await chooseArtwork(page, "Character", "Attendance Hero");
    await page.getByLabel(/I accept this event/).check();
    await page
      .getByRole("button", { name: "Join roster", exact: true })
      .click();
    await expect(page.locator("#my-signup > .raid-badge")).toHaveText(
      "Signed up",
    );
    await page.getByRole("radio", { name: "Absent", exact: true }).check();
    await page.getByLabel(/I accept this event/).check();
    await page
      .getByRole("button", { name: "Save Absent", exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: "Absent", exact: true }),
    ).toContainText("Attendance Hero (you)");
    await expect(page.locator("#my-signup > .raid-badge")).toHaveText("Absent");
    await expect(
      page.getByRole("button", { name: "Accept Attendance Hero", exact: true }),
    ).toHaveCount(0);
    await page.getByRole("radio", { name: "Tentative", exact: true }).check();
    await page.getByLabel(/I accept this event/).check();
    await page
      .getByRole("button", { name: "Save Tentative", exact: true })
      .click();
    await expect(
      page.getByRole("region", { name: "Tentative", exact: true }),
    ).toContainText("Attendance Hero (you)");
    await expect(
      page.getByRole("region", { name: "Absent", exact: true }),
    ).toHaveCount(0);
    await smokeScreen(page, `availability-${eventType}`);
    await page.getByRole("radio", { name: "Joining", exact: true }).check();
    await page.getByLabel(/I accept this event/).check();
    await page
      .getByRole("button", { name: "Update signup", exact: true })
      .click();
    await expect(page.locator("#my-signup > .raid-badge")).toHaveText(
      "Signed up",
    );
    await expect(
      page.getByRole("region", { name: "Tentative", exact: true }),
    ).toHaveCount(0);
    expect(await db.foreverRaidSignup.count({ where: { eventId } })).toBe(1);
  }
});
test("Raid-Helper signup import reviews aliases on desktop/mobile and is organizer-only", async ({
  page,
  context,
}) => {
  await signIn(context);
  const created = await page.request.post("/api/raids", {
    headers: { Origin: origin },
    data: {
      requestKey: randomUUID(),
      game: "forever",
      realm: "",
      eventType: "questing",
      title: "Legacy signup import",
      confirmDiscordPublication: true,
      raidName: "Northshire questing",
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
      localStart: "2035-11-05T08:30",
      durationMinutes: 840,
      signupMinutesBefore: 0,
      reserveMinutesBefore: 0,
      capacity: 5,
      roleCaps: { tank: 1, healer: 1, damage: 3 },
      admission: "open",
      description: "Synthetic local browser import",
      catalogId: null,
      reserveLimit: 0,
      reserveLimits: null,
      allowDuplicates: false,
      hardReserves: [],
    },
  });
  expect(created.status()).toBe(201);
  const { id } = z.object({ id: z.string() }).parse(await created.json());
  const source = JSON.stringify({
    ...raidHelperFixture,
    signUps: raidHelperFixture.signUps.slice(0, 2),
  });
  await page.goto(`/raids/${id}`);
  const importButton = page
    .locator(".raid-event-actions")
    .getByRole("button", { name: "Import Raid-Helper signups", exact: true });
  await expect(importButton).toBeVisible();
  await expect(page.locator(".raid-management")).not.toHaveAttribute(
    "open",
    "",
  );
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(importButton).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `artifacts/smoke-import-action-${width}.png`,
      fullPage: false,
    });
  }
  await importButton.click();
  const modal = page.getByRole("dialog", {
    name: "Import signups",
    exact: true,
  });
  await modal.getByLabel("JSON export", { exact: true }).fill(source);
  await modal
    .getByRole("button", { name: "Preview players", exact: true })
    .click();
  await expect(modal.getByText("2 selected · 2 in source")).toBeVisible();
  await expect(
    modal.getByLabel("Class for <TEST> Organizer", { exact: true }),
  ).toHaveValue("Warrior");
  await expect(
    modal.getByLabel("Specialization for <TEST>Healer", { exact: true }),
  ).toHaveValue("Restoration");
  await expect(
    modal.getByRole("button", { name: "Import 2 players", exact: true }),
  ).toBeDisabled();
  for (const width of [1440, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
    expect(
      await modal.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
    if (width === 1440 || width === 360) {
      const scan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(scan.violations.map((violation) => violation.id)).toEqual([]);
      await page.screenshot({
        path: `artifacts/smoke-signup-import-${width}.png`,
        fullPage: true,
      });
    }
  }
  await modal
    .getByLabel("I reviewed each character name, role and attendance choice.")
    .check();
  await modal
    .getByRole("button", { name: "Import 2 players", exact: true })
    .click();
  await expect(modal.getByRole("status")).toContainText("2 imported");
  await modal.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    page.getByText("Imported signup · rules need review"),
  ).toHaveCount(2);
  const signups = await db.foreverRaidSignup.findMany({
    where: { eventId: id },
  });
  expect(signups).toHaveLength(2);
  expect(
    signups.every(
      (signup) =>
        signup.status === "registered" && signup.acknowledgedAt === null,
    ),
  ).toBe(true);
  await context.clearCookies();
  await signIn(context, 1);
  await page.goto(`/raids/${id}`);
  await expect(
    page.getByText("Your signup was imported.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Acknowledge event rules", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Import Raid-Helper signups",
      exact: true,
    }),
  ).toHaveCount(0);
  const denied = await page.request.post(`/api/raids/${id}/import`, {
    headers: { Origin: origin },
    data: { operation: "preview", source },
  });
  expect(denied.status()).toBe(403);
  expect(denied.headers()["cache-control"]).toBe("private, no-store");
});

test("Imported four-player leveling roster renders every character, notes and organizer views without runtime errors", async ({
  page,
  context,
}) => {
  test.skip(
    process.env.FOREVER_RAIDS_ACCESS_MODE !== "members" ||
      process.env.FOREVER_RAIDS_E2E_DISCORD !== "true",
    "Run with the isolated member-beta Discord transport.",
  );
  const errors: string[] = [];
  page.on("pageerror", (error: Error) => errors.push(error.message));
  await signIn(context);
  for (const discordId of raidHelperFixture.signUps
    .slice(2)
    .map((row) => row.userId)) {
    const member = await db.foreverMember.create({
      data: { discordId, displayName: "Synthetic imported browser member" },
    });
    memberIds.push(member.id);
  }
  const created = await page.request.post("/api/raids", {
    headers: { Origin: origin },
    data: {
      requestKey: randomUUID(),
      game: "forever",
      realm: "",
      eventType: "questing",
      title: "Four-player imported leveling group",
      raidName: "Northshire questing",
      confirmDiscordPublication: true,
      region: "EU",
      faction: "Alliance",
      ruleset: "PvP",
      localStart: "2035-11-05T08:30",
      durationMinutes: 840,
      signupMinutesBefore: 0,
      reserveMinutesBefore: 0,
      capacity: 5,
      roleCaps: { tank: 1, healer: 1, damage: 3 },
      admission: "open",
      description:
        "Synthetic local regression for imported leveling participants.",
      catalogId: null,
      reserveLimit: 0,
      reserveLimits: null,
      allowDuplicates: false,
      hardReserves: [],
    },
  });
  expect(created.status()).toBe(201);
  const { id } = z.object({ id: z.string() }).parse(await created.json());
  const member = await db.foreverMember.findUniqueOrThrow({
    where: { id: memberIds[0] },
  });
  const service = raidService(db);
  const character = await service.addCharacter(member, {
    game: "forever",
    realm: "",
    name: "Existing Warrior",
    className: "Warrior",
    specialization: "Protection",
    region: "EU",
    faction: "Alliance",
    ruleset: "PvP",
  });
  await service.signup(member, id, {
    characterId: character.id,
    role: "tank",
    specialization: "Protection",
    attendance: "joining",
    acknowledge: true,
  });
  await page.goto(`/raids/${id}`);
  await page
    .getByRole("button", { name: "Import Raid-Helper signups", exact: true })
    .click();
  const modal = page.getByRole("dialog", {
    name: "Import signups",
    exact: true,
  });
  await modal.getByLabel("JSON export", { exact: true }).fill(
    JSON.stringify({
      ...raidHelperFixture,
      signUps: raidHelperFixture.signUps.map((row, index) =>
        index === 3
          ? {
              ...row,
              note: "May already be leveled, can help with dungeon quests, and will confirm the Paladin character before launch.",
            }
          : row,
      ),
    }),
  );
  await modal
    .getByRole("button", { name: "Preview players", exact: true })
    .click();
  await expect(modal.getByText("3 selected · 4 in source")).toBeVisible();
  await modal
    .getByLabel("Character name for Player_One", { exact: true })
    .fill("kull");
  await modal
    .getByLabel("I reviewed each character name, role and attendance choice.")
    .check();
  await modal
    .getByRole("button", { name: "Import 3 players", exact: true })
    .click();
  await expect(modal.getByRole("status")).toContainText("3 imported");
  await page.screenshot({
    path: "artifacts/smoke-import-receipt.png",
    fullPage: false,
  });
  await modal.getByRole("button", { name: "Done", exact: true }).click();
  const facts = page.locator(".raid-event-facts");
  await expect(
    facts.getByText("4 signed up · 0 confirmed", { exact: true }),
  ).toBeVisible();
  const roster = page.getByRole("region", {
    name: "Open signups",
    exact: true,
  });
  for (const name of ["Existing Warrior (you)", "Healer", "Raider", "kull"])
    await expect(roster.getByText(name, { exact: true })).toBeVisible();
  for (const summary of await roster
    .locator(".raid-imported-note > summary")
    .all())
    await summary.click();
  await expect(
    roster.getByText("Can help the group after leveling.", { exact: true }),
  ).toBeVisible();
  await smokeScreen(page, "four-player-import");
  await page.getByRole("button", { name: "Edit event", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Edit event", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByText("Connection interrupted", { exact: true }),
  ).toHaveCount(0);
  await expect(roster.getByText("kull", { exact: true })).toBeVisible();
  for (const [index, name] of [
    "Existing Warrior",
    "Healer",
    "Raider",
    "kull",
  ].entries()) {
    await page
      .getByRole("button", { name: `Accept ${name}`, exact: true })
      .click();
    await expect(
      facts.getByText(`4 signed up · ${index + 1} confirmed`, { exact: true }),
    ).toBeVisible();
  }
  await expect(facts.getByText("0 signed up", { exact: false })).toHaveCount(0);
  await smokeScreen(page, "four-player-confirmed");
  expect(errors).toEqual([]);
});

test("Players offer off-specs and leaders select one raid build with explicit loot terms", async ({ page, context }) => {
  test.setTimeout(180000);
  const service = raidService(db, undefined, { deferDiscordPublication: true });
  const organizer = await db.foreverMember.findUniqueOrThrow({ where: { id: memberIds[0] } });
  const player = await db.foreverMember.findUniqueOrThrow({ where: { id: memberIds[1] } });
  const character = await service.addCharacter(player, { name: "Flexible Browser", className: "Shaman", specialization: "Enhancement", region: "EU", faction: "Alliance", ruleset: "PvP" });
  const eventId = await service.create(organizer, { requestKey: randomUUID(), game: "forever", realm: "", eventType: "raid", title: "Synthetic flexible raid", raidName: "Barrow Deeps", region: "EU", faction: "Alliance", ruleset: "PvP", localStart: "2035-11-05T19:00", durationMinutes: 120, signupMinutesBefore: 15, reserveMinutesBefore: 15, capacity: 10, roleCaps: { tank: 2, healer: 2, damage: 6 }, admission: "open", description: "Synthetic flexible signup browser fixture", catalogId: null, reserveLimit: 0, allowDuplicates: false, hardReserves: [] });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(context, 1);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`/raids/${eventId}`);
  const picker = page.locator("details.raid-signup-character");
  if (await picker.getAttribute("open") === null) await picker.locator("summary").click();
  await picker.locator("label.raid-character-choice").filter({ has: page.getByRole("radio", { name: "Flexible Browser", exact: true }) }).click();
  await expect(page.getByRole("radio", { name: "Flexible Browser", exact: true })).toBeChecked();
  await page.getByRole("combobox", { name: "Off-spec", exact: true }).selectOption("Restoration");
  await page.getByRole("combobox", { name: "Off-spec role", exact: true }).selectOption("healer");
  await page.getByRole("checkbox", { name: "I can bring the gear and consumables for this off-spec.", exact: true }).check();
  await page.getByRole("button", { name: "Add off-spec", exact: true }).click();
  await expect(page.locator(".raid-build-choice-list")).toContainText("Restoration · Healer");
  await page.getByRole("checkbox", { name: /I accept this event's roster and loot rules/ }).check();
  await page.getByRole("button", { name: "Join roster", exact: true }).click();
  await expect(page.getByRole("region", { name: "Open signups", exact: true })).toContainText("Also plays:");
  const saved = (await service.get(player, eventId)).signups[0];
  expect(saved.buildOptions?.alternatives).toEqual([{ specialization: "Restoration", role: "healer" }]);
  expect((await service.characters(player)).find((row) => row.id === character.id)?.buildOptions?.preferred.specialization).toBe("Enhancement");
  await signIn(context);
  await page.reload();
  await page.getByRole("combobox", { name: "Available role", exact: true }).selectOption("healer");
  const waiting = page.getByRole("region", { name: "Open signups", exact: true });
  await expect(waiting).toContainText("Flexible Browser");
  await waiting.getByRole("button", { name: "Choose Flexible Browser's raid spec and loot", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Select Flexible Browser's raid build", exact: true });
  await dialog.getByRole("combobox", { name: "Assigned raid spec", exact: true }).selectOption("Restoration:healer");
  await expect(dialog).toContainText("MS loot: Restoration · Healer");
  await dialog.screenshot({ path: "artifacts/flexible-assignment-mobile.png" });
  await dialog.getByRole("button", { name: "Add to roster", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  const party = page.getByRole("region", { name: "Group 1", exact: true });
  await expect(party).toContainText("Restoration · Shaman");
  await expect(party).toContainText("Preferred:");
  await expect(party).toContainText("MS loot: Restoration · Healer");
  expect((await service.get(organizer, eventId)).signups.filter((row) => row.status === "accepted")).toHaveLength(1);
  expect((await service.characters(player)).find((row) => row.id === character.id)?.specialization).toBe("Enhancement");
  await signIn(context, 1);
  await page.reload();
  await page.getByRole("combobox", { name: "Off-spec", exact: true }).selectOption("Elemental");
  await page.getByRole("combobox", { name: "Off-spec role", exact: true }).selectOption("damage");
  await page.getByRole("checkbox", { name: "I can bring the gear and consumables for this off-spec.", exact: true }).check();
  await page.getByRole("button", { name: "Add off-spec", exact: true }).click();
  await page.getByRole("checkbox", { name: /I accept this event's roster and loot rules/ }).check();
  await page.getByRole("button", { name: "Update signup", exact: true }).click();
  await expect(party).toContainText("Elemental · DPS");
  const updated = (await service.get(player, eventId)).signups[0];
  expect(updated.status).toBe("accepted");
  expect(updated.character.specialization).toBe("Restoration");
  expect(updated.role).toBe("healer");
  await signIn(context);
  await page.reload();
  await party.getByRole("button", { name: "Choose Flexible Browser's raid spec and loot", exact: true }).click();
  await dialog.getByRole("checkbox", { name: "Agree a different MS loot spec", exact: true }).check();
  await expect(dialog.getByRole("button", { name: "Save assignment", exact: true })).toBeDisabled();
  await dialog.getByRole("combobox", { name: "MS loot spec", exact: true }).selectOption("Enhancement:damage");
  await dialog.getByLabel("Loot agreement", { exact: true }).fill("Player agreed in voice to keep DPS loot");
  await dialog.getByRole("button", { name: "Save assignment", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(party).toContainText("MS loot: Enhancement · DPS");
  await expect(party).toContainText("Player agreed in voice");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await party.screenshot({ path: "artifacts/flexible-roster-mobile.png" });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await party.screenshot({ path: "artifacts/flexible-roster-desktop.png" });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    const controlsFit = await party.locator(".raid-party-player-controls").evaluate((controls): boolean => {
      const rectangles = Array.from(controls.children, (element) => element.getBoundingClientRect());
      const bounds = controls.getBoundingClientRect();
      const selector = controls.querySelector("select")!.getBoundingClientRect();
      return selector.width >= 100 && rectangles.every((rectangle, index) =>
        rectangle.left >= bounds.left - 1 && rectangle.right <= bounds.right + 1 &&
        rectangles.slice(index + 1).every((other) =>
          Math.min(rectangle.right, other.right) - Math.max(rectangle.left, other.left) <= 1 ||
          Math.min(rectangle.bottom, other.bottom) - Math.max(rectangle.top, other.top) <= 1,
        ),
      );
    });
    expect(controlsFit, `Assignment and roster controls fit at ${width}px`).toBe(true);
  }
  expect(errors).toEqual([]);
});
