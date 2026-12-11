import { expect, test } from "@playwright/test";

import { chooseSegment, openWorkbench, sidebar, visible } from "./helpers.js";

test("首次使用：opens a repository, connects a CLI, accepts the first work item and enters the board", async ({
  page,
}) => {
  await openWorkbench(page, "empty&tick=0");
  await expect(page.getByRole("button", { name: "打开仓库…", exact: true })).toBeVisible(visible);
  await expect(sidebar(page)).toHaveCount(0);
  await page.getByRole("button", { name: "打开仓库…", exact: true }).click();
  const goal = page.getByRole("radio", { name: /做一个产品或功能/ });
  await goal.focus();
  await goal.press("Space");
  await expect(goal).toBeChecked();
  await page.getByRole("button", { name: "连接 Agent", exact: true }).click();
  await page.getByRole("radio", { name: "Claude Code", exact: true }).click();
  await expect(page.getByRole("button", { name: "用 Claude Code 开始" })).toBeEnabled(visible);
  await expect(page.getByRole("radio", { name: "Cursor", exact: true })).toBeDisabled();

  await page.getByRole("button", { name: "用 Claude Code 开始" }).click();
  await expect(page.getByRole("heading", { name: "第一项工作" })).toBeVisible(visible);

  await page.getByRole("button", { name: "提议第一项工作" }).click();
  await page.getByRole("button", { name: /接受并写入/ }).click();
  await expect(page.getByRole("button", { name: "开始第一项工作" })).toBeVisible(visible);

  // the shell arrives only when the person says they are done
  await expect(sidebar(page)).toHaveCount(0);
  await page.getByRole("button", { name: "进入看板" }).click();
  await expect(page.getByRole("heading", { name: "工作", exact: true })).toBeVisible(visible);

  await chooseSegment(page, "树");
  await expect(page.getByRole("button", { name: "补齐 README 快速开始", exact: true })).toBeVisible(
    visible,
  );
});
