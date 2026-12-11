import { expect, test } from "@playwright/test";

import { openWorkbench, sidebar, visible } from "./helpers.js";

test("首次使用：opens a repository, states a goal, accepts the proposed work and enters the workbench", async ({
  page,
}) => {
  await openWorkbench(page, "empty&tick=0");
  await expect(page.getByRole("heading", { name: "选一个项目", exact: true })).toBeVisible(visible);
  await expect(sidebar(page)).toHaveCount(0);
  await page.getByRole("button", { name: "打开仓库…", exact: true }).click();

  // 读材料: an empty repository starts from what the person wants to make
  const steps = page.getByRole("list", { name: "步骤", exact: true });
  await expect(steps.locator('[aria-current="step"]')).toHaveText("读材料", visible);
  await page
    .getByRole("textbox", { name: "想做什么？", exact: true })
    .fill("做一个相册首页，按月份分组");
  await page.getByRole("button", { name: "下一步", exact: true }).click();

  // 搭建: the lead proposes; nothing is written yet
  await expect(steps.locator('[aria-current="step"]')).toHaveText("搭建", visible);
  await expect(sidebar(page)).toHaveCount(0);
  const next = page.getByRole("button", { name: "下一步", exact: true });
  await expect(next).toBeEnabled(visible);
  await next.click();

  // 确认: the person accepts the plan, and only then the shell arrives
  await expect(steps.locator('[aria-current="step"]')).toHaveText("确认", visible);
  await expect(page.getByRole("region", { name: "工作提议", exact: true })).toBeVisible(visible);
  await expect(sidebar(page)).toHaveCount(0);
  await page.getByRole("button", { name: "写入并开始", exact: true }).click();

  await expect(sidebar(page)).toBeVisible(visible);
  await expect(sidebar(page).getByRole("button", { name: /^总负责/ })).toBeVisible(visible);
});
