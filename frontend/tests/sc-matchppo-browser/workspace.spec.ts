import { test, expect, type Page, type TestInfo } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import { installProtocol } from "./harness";
import { fixtures, clone } from "../sc-matchppo-fixtures";
async function capture(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const directory = path.resolve("docs/evidence/sc-matchppo");
  await fs.mkdir(directory, { recursive: true });
  await page.screenshot({
    path: path.join(directory, `${info.project.name}-${name}.png`),
    fullPage: (await page.getByRole("dialog").count()) === 0,
  });
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);
}
test("explicit Start, REVIEW, read-only reload and complete machine topology", async ({
  page,
}, info) => {
  const state = await installProtocol(page);
  await page.goto("/dispatch-simulator");
  await page.getByLabel("Scenario preset").selectOption("dropout-50");
  await page
    .getByRole("button", { name: "Create session", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Inspect machine M24", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("12 / 24 machines reporting sensors", { exact: false }),
  ).toBeVisible();
  await noOverflow(page);
  await capture(page, info, "dispatch");
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await expect(page.getByText("Assignment proposal at hour 0")).toBeVisible();
  const posts = state.posts.length;
  await page.reload();
  await expect(page.getByText("Assignment proposal at hour 0")).toBeVisible();
  expect(state.posts).toHaveLength(posts);
  await expect(
    page.getByRole("button", { name: "Run", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Review assignments", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await capture(page, info, "review-wait");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Review assignments", exact: true }),
  ).toBeFocused();
});
test("422 retains selection, separate confirmation dispatches CM, history survives reload", async ({
  page,
}, info) => {
  const state = await installProtocol(page, fixtures.review);
  await page.goto(
    `/dispatch-simulator?session=${fixtures.review.sessionId}&machine=M1`,
  );
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("button", { name: "Review current assignments" })
    .click();
  await page
    .getByLabel("Decision reason")
    .fill("Reviewed M1 corrective service");
  state.rejectNext = true;
  await page
    .getByRole("button", { name: "Approve matching", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm dispatch" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "machine busy: 1",
  );
  await expect(page.getByLabel("Decision reason")).toHaveValue(
    "Reviewed M1 corrective service",
  );
  await capture(page, info, "assignment-error");
  await page.getByRole("button", { name: "Back to editing" }).click();
  await page
    .getByRole("button", { name: "Approve matching", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm dispatch" }).click();
  await expect(page.getByRole("dialog")).toContainText("M1 · L1 / position 1");
  await expect(page.getByRole("dialog")).toContainText("T1 · CM · M1");
  await capture(page, info, "machine-repair");
  await page
    .getByRole("button", { name: "Close machine", exact: true })
    .click();
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await page
    .getByRole("button", { name: "Review assignments", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Approve matching", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm dispatch" }).click();
  await expect(
    page
      .locator(".sc-activity li strong")
      .getByText("CM completed", { exact: true }),
  ).toBeVisible();
  const count = state.posts.length;
  await page.reload();
  await expect(
    page
      .locator(".sc-activity li strong")
      .getByText("CM completed", { exact: true }),
  ).toBeVisible();
  expect(state.posts).toHaveLength(count);
  await noOverflow(page);
});
test("lost response and stale revision never auto-resubmit", async ({
  page,
}, info) => {
  const state = await installProtocol(page, fixtures.running);
  await page.goto(`/dispatch-simulator?session=${fixtures.running.sessionId}`);
  state.loseNext = true;
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Recover same request" }),
  ).toBeVisible();
  const original = state.posts[0];
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Recover same request" }),
  ).toBeVisible();
  expect(state.posts).toHaveLength(1);
  await capture(page, info, "recovery-pending");
  await page.getByRole("button", { name: "Recover same request" }).click();
  await expect(
    page.getByRole("button", { name: "Recover same request" }),
  ).toHaveCount(0);
  expect(state.posts[1]).toEqual(original);
  await page
    .getByRole("button", { name: "Review assignments", exact: true })
    .click();
  state.staleNext = true;
  await page
    .getByRole("button", { name: "Approve matching", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm dispatch" }).click();
  await expect(
    page.getByRole("button", { name: "Review refreshed proposal" }),
  ).toBeVisible();
  await capture(page, info, "stale-review");
  const count = state.posts.length;
  await page.waitForTimeout(350);
  expect(state.posts).toHaveLength(count);
  await noOverflow(page);
});
test("dropout 12 to 4, all six real-ID 3D stations and WebGL fallback", async ({
  page,
}, info) => {
  const state = await installProtocol(page, fixtures.hour47);
  await page.goto(
    `/sc-matchppo/factory?session=${fixtures.hour47.sessionId}&line=L4`,
  );
  await expect(
    page.getByText("12 / 24 machines reporting sensors", { exact: false }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Step", exact: true }).click();
  await expect(
    page.getByText("4 / 24 machines reporting sensors", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText("Signal lost", { exact: true })).toHaveCount(8);
  await capture(page, info, "dropout-48");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(
    page.getByLabel("Stations in selected line").getByRole("button"),
  ).toHaveCount(6);
  await expect(page.locator(".sc-scene canvas")).toBeVisible();
  await expect(
    page.locator(".sc-scene button.sim-twin-marker").filter({ hasText: "M24" }),
  ).toBeVisible();
  await capture(page, info, "line-3d");
  await page.getByLabel("Production line").selectOption("L2");
  await expect(page.getByLabel("Stations in selected line")).toContainText(
    "M12",
  );
  expect(state.posts).toHaveLength(1);
  await noOverflow(page);
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.reload();
  await expect(page.getByText(/3D\/WebGL is unavailable/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Inspect machine M\d+$/ }),
  ).toHaveCount(24);
});
test("paired Compare and What-if use backend windows, trial source is unchanged", async ({
  page,
}, info) => {
  const state = await installProtocol(page, fixtures.review);
  await page.goto(`/sc-matchppo/compare?session=${fixtures.review.sessionId}`);
  await page
    .getByRole("button", { name: "Run comparison", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "SC-MatchPPO and Dynamic Priority" }),
  ).toBeVisible();
  await capture(page, info, "compare");
  const before = clone(state.session);
  await page.goto(`/sc-matchppo/what-if?session=${fixtures.review.sessionId}`);
  await page
    .getByRole("button", { name: "Review assignments", exact: true })
    .click();
  await page.getByRole("button", { name: "Select WAIT" }).click();
  await page
    .getByRole("button", { name: "Preview What-if", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Original and alternative decision" }),
  ).toBeVisible();
  expect(state.session).toEqual(before);
  await page.getByRole("slider").fill("3");
  await expect(page).toHaveURL(/analysisHour=3/);
  await capture(page, info, "what-if");
  const count = state.posts.length;
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Original and alternative decision" }),
  ).toBeVisible();
  expect(state.posts).toHaveLength(count);
  await noOverflow(page);
});
test("runtime unavailable and viewer states do not fabricate a session", async ({
  page,
}, info) => {
  const state = await installProtocol(page, undefined, "VIEWER");
  state.unavailable = true;
  await page.goto("/dispatch-simulator");
  await expect(page.getByText(/waiting for its runtime/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create session", exact: true }),
  ).toBeDisabled();
  await capture(page, info, "runtime-unavailable");
  expect(state.posts).toHaveLength(0);
  await noOverflow(page);
});
