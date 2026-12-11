import { expect, test } from "@playwright/test";

import { boardColumn, openSeeded, sidebar, visible } from "./helpers.js";

const GOAL = "支持企业微信登录";

test("总负责：writes a task from its conversation, and undoes it again", async ({ page }) => {
  await openSeeded(page);

  await sidebar(page).getByRole("button", { name: "Ada", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ada", exact: true })).toBeVisible(visible);
  await page.getByPlaceholder(/描述一个目标/).fill(GOAL);
  await page.getByRole("button", { name: "发送" }).click();

  await expect(page.getByText(new RegExp(`创建了任务 .*「${GOAL}」`))).toBeVisible(visible);
  await page.getByRole("button", { name: "撤销" }).click();
  await expect(page.getByText("已撤销")).toBeVisible(visible);

  await sidebar(page).getByRole("button", { name: /^工作/ }).click();
  await expect(page.getByRole("heading", { name: "工作", exact: true })).toBeVisible(visible);
  await expect(boardColumn(page, "待派发").getByText(GOAL)).toHaveCount(0);
});
