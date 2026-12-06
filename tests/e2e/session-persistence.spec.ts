import { test, expect, chromium, type BrowserContext } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const origin =
  process.env.MEMBER_SESSION_BROWSER_ORIGIN || "http://127.0.0.1:19306";
if (!["localhost", "127.0.0.1"].includes(new URL(origin).hostname))
  throw new Error(
    "Session browser tests require an isolated localhost server.",
  );
const cookieName = `${new URL(origin).protocol === "https:" ? "__Secure-" : ""}forever-member.session-token`;

test("Discord login survives a real browser restart, renews while active and stays signed out after logout", async () => {
  test.setTimeout(120000);
  const profile = await mkdtemp(path.join(tmpdir(), "member-session-browser-"));
  const launch = (): Promise<BrowserContext> =>
    chromium.launchPersistentContext(profile, {
      channel: "chrome",
      headless: true,
      ignoreHTTPSErrors: new URL(origin).protocol === "https:",
    });
  let context: BrowserContext | undefined;
  try {
    context = await launch();
    let page = await context.newPage();
    await page.route("https://discord.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<title>Synthetic Discord authorization</title>",
      }),
    );
    await page.goto(`${origin}/account/characters`);
    await page
      .getByRole("button", { name: "Sign in with Discord", exact: true })
      .click();
    await expect(page).toHaveURL(
      /^https:\/\/discord\.com\/api\/oauth2\/authorize/,
    );
    const authorization = new URL(page.url());
    const callback = new URL(authorization.searchParams.get("redirect_uri")!);
    expect(callback.origin).toBe(origin);
    callback.searchParams.set("code", "synthetic-browser-authorization-code");
    callback.searchParams.set(
      "state",
      authorization.searchParams.get("state")!,
    );
    callback.searchParams.set("iss", "https://discord.com");
    await page.goto(callback.href);
    await expect(
      page.getByRole("button", { name: "Sign out", exact: true }),
    ).toBeVisible();
    const initial = (await context.cookies(origin)).find(
      (cookie) => cookie.name === cookieName,
    );
    expect(initial?.httpOnly).toBe(true);
    expect(initial!.expires - Date.now() / 1000).toBeGreaterThan(29 * 86400);
    expect(
      await page.evaluate(() =>
        document.cookie.includes("forever-member.session-token"),
      ),
    ).toBe(false);
    await context.close();
    context = undefined;

    context = await launch();
    page = await context.newPage();
    await page.clock.install();
    let renewals = 0;
    page.on("response", (response) => {
      if (
        response.url() === `${origin}/api/community/auth/session` &&
        response.ok()
      )
        renewals++;
    });
    await page.goto(`${origin}/account/characters`);
    await expect(
      page.getByRole("button", { name: "Sign out", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Sign in with Discord", exact: true }),
    ).toHaveCount(0);
    await expect.poll(() => renewals).toBeGreaterThan(0);
    const before = (await context.cookies(origin)).find(
      (cookie) => cookie.name === cookieName,
    )!;
    const firstRenewals = renewals;
    await page.clock.fastForward(16 * 60000);
    await expect.poll(() => renewals).toBeGreaterThan(firstRenewals);
    const after = (await context.cookies(origin)).find(
      (cookie) => cookie.name === cookieName,
    )!;
    expect(after.value !== before.value).toBe(true);
    expect(after.expires - Date.now() / 1000).toBeGreaterThan(29 * 86400);

    await page.route("**/api/community/auth/session", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: '{"error":"Synthetic outage"}',
      }),
    );
    const outage = page.waitForResponse(
      (response) =>
        response.url() === `${origin}/api/community/auth/session` &&
        response.status() === 503,
    );
    await page.clock.fastForward(16 * 60000);
    await outage;
    await expect(
      page.getByRole("button", { name: "Sign out", exact: true }),
    ).toBeVisible();
    expect(
      (await context.cookies(origin)).some(
        (cookie) => cookie.name === cookieName,
      ),
    ).toBe(true);
    await page.unroute("**/api/community/auth/session");
    const recoveryRenewals = renewals;
    await page.clock.fastForward(61000);
    await expect.poll(() => renewals).toBeGreaterThan(recoveryRenewals);

    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Sign in with Discord", exact: true }),
    ).toBeVisible();
    expect(
      (await context.cookies(origin)).some(
        (cookie) => cookie.name === cookieName,
      ),
    ).toBe(false);
    await context.close();
    context = undefined;
    context = await launch();
    page = await context.newPage();
    await page.goto(`${origin}/account/characters`);
    await expect(
      page.getByRole("button", { name: "Sign in with Discord", exact: true }),
    ).toBeVisible();
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
