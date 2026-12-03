import { test, expect } from "@playwright/test";
/** Opt-in acceptance against AIMS + PostgreSQL + the owner-provided pinned runtime.
 * No request interception, service token, synthetic fallback or automatic fixture pass.
 */
test("real release: create, review, incident/sensor history, completion and read-only reload", async ({
  page,
}, info) => {
  const posts: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().includes("/research/sc-matchppo/")
    )
      posts.push(request.url());
  });
  const identity = await page.request.get("/api/v1/auth/me");
  if (!identity.ok()) {
    await page.goto("/login");
    const username = process.env.SC_MATCHPPO_USERNAME,
      password = process.env.SC_MATCHPPO_PASSWORD;
    if (!username || !password)
      throw new Error(
        "An ENGINEER login or SC_MATCHPPO_AUTH_STATE is required for live acceptance.",
      );
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: /sign in/i }).click();
    await page.waitForURL((url) => url.pathname !== "/login");
  }
  await page.goto("/dispatch-simulator");
  const newSession = page.getByRole("button", {
    name: "New session",
    exact: true,
  });
  if (
    (await page
      .getByRole("button", { name: "Create session", exact: true })
      .count()) === 0
  )
    await newSession.click();
  await page.getByLabel("Scenario preset").selectOption("dropout-50");
  await page.getByLabel("Scenario seed").fill("991234321");
  await page.getByLabel("Review mode").selectOption("MANUAL");
  await page
    .getByRole("button", { name: "Create session", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Inspect machine M24", exact: true }),
  ).toBeVisible();
  const session = new URL(page.url()).searchParams.get("session");
  expect(session).toBeTruthy();
  let inspected = false,
    completed = false;
  for (let hour = 0; hour < 50; hour++) {
    await page.getByRole("button", { name: "Step", exact: true }).click();
    await expect(
      page.getByText(`Assignment proposal at hour ${hour}`, { exact: true }),
    ).toBeVisible();
    const failed = page.locator('.sc-machine[data-status="FAILED"]').first();
    if (!inspected && (await failed.count())) {
      await failed.click();
      await expect(page.getByRole("dialog")).toContainText("Sensor history");
      await expect(
        page.getByRole("dialog").getByText(/Reading machine history/),
      ).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("live-machine.png") });
      await page
        .getByRole("button", { name: "Close machine", exact: true })
        .click();
      inspected = true;
    }
    await page
      .getByRole("button", { name: "Review assignments", exact: true })
      .click();
    await page
      .getByLabel("Decision reason")
      .fill("Integrated SC-MatchPPO frontend acceptance");
    await page
      .getByRole("button", { name: "Approve matching", exact: true })
      .click();
    await page.getByRole("button", { name: "Confirm dispatch" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".sim-clock strong")).toContainText(
      `Hour ${hour + 1}`,
    );
    await expect(
      page.getByRole("region", { name: "Simulation activity" }).getByText(
        "Reading events at the current revision…",
      ),
    ).toHaveCount(0);
    completed ||=
      (await page
        .locator(
          '.sc-activity li[data-event="CM_COMPLETED"],.sc-activity li[data-event="PM_COMPLETED"]',
        )
        .count()) > 0;
    if (hour === 47) {
      await expect(
        page.getByText("4 / 24 machines reporting sensors", { exact: false }),
      ).toBeVisible();
      await page.screenshot({
        path: info.outputPath("live-dropout-48.png"),
        fullPage: true,
      });
    }
  }
  expect(inspected, "A real machine incident must be inspectable").toBe(true);
  expect(completed, "A server job completion must be observed").toBe(true);
  const count = posts.length;
  await page.reload();
  await expect(page.locator(".sim-clock strong")).toContainText("Hour 50");
  expect(new URL(page.url()).searchParams.get("session")).toBe(session);
  expect(posts).toHaveLength(count);
  await expect(
    page.getByRole("button", { name: "Run", exact: true }),
  ).toBeEnabled();
  await page.screenshot({
    path: info.outputPath("live-reloaded.png"),
    fullPage: true,
  });
});
