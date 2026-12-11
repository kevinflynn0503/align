import { expect, test, type Page } from "@playwright/test";

import { openSeeded, sidebar, visible } from "./helpers.js";

const GOAL = "支持企业微信登录";

const hasGoalTask = (page: Page) =>
  page.evaluate(async (title) => {
    const host = (window as unknown as { host: import("@align/contracts").Host }).host;
    return (await host.tasks()).some((task) => task.title === title);
  }, GOAL);

test("总负责：writes a task from its conversation, and undoes it again", async ({ page }) => {
  await openSeeded(page);

  await sidebar(page)
    .getByRole("button", { name: /^总负责/ })
    .click();
  await page.getByPlaceholder(/描述一个目标/).fill(GOAL);
  await page.getByRole("button", { name: "发送" }).click();

  await expect(page.getByText(new RegExp(`创建了任务 .*「${GOAL}」`))).toBeVisible(visible);
  await expect.poll(() => hasGoalTask(page)).toBe(true);
  await page.getByRole("button", { name: "撤销" }).click();
  // the undone entry keeps its line but its button is spent
  await expect(page.getByRole("button", { name: "撤销" })).toBeDisabled(visible);

  await expect.poll(() => hasGoalTask(page)).toBe(false);
  // the undone task is gone from the channel it was written to
  await sidebar(page)
    .getByRole("button", { name: /^# 登录与账户/ })
    .click();
  await expect(page.getByRole("heading", { name: "登录与账户", exact: true })).toBeVisible(visible);
  await expect(page.getByText("加短信验证码")).toBeVisible(visible);
  await expect(page.getByText(GOAL)).toHaveCount(0);
});
