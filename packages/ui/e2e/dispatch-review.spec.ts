import { expect, test } from "@playwright/test";

import { drawer, openSeeded, sidebar, visible } from "./helpers.js";

const TITLE = "轮换 .env 里的密钥";

test("派发：streams in the drawer, the agent's question is answered, then the change is merged", async ({
  page,
}) => {
  await openSeeded(page);

  await sidebar(page).getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("menuitem", { name: "新建任务" }).click();
  const dialog = page.getByRole("dialog", { name: "新任务" });
  await expect(dialog).toBeVisible(visible);
  await dialog.getByRole("textbox", { name: "名称", exact: true }).fill(TITLE);
  await dialog.getByRole("combobox", { name: "上级", exact: true }).click();
  await page
    .getByRole("option", { name: /登录与账户/ })
    .first()
    .click();
  await dialog.getByRole("button", { name: /^创建/ }).click();

  const detail = drawer(page);
  await expect(detail).toBeVisible(visible);
  await expect(detail.getByRole("heading", { name: TITLE })).toBeVisible(visible);
  await detail.getByRole("button", { name: /派给/ }).click();
  const panel = drawer(page, "运行详情");

  await expect(panel.getByText(`开始处理「${TITLE}」`).first()).toBeVisible(visible);
  await expect(panel.getByRole("button", { name: "用内存配置" })).toBeVisible(visible);
  await panel.getByRole("button", { name: "用内存配置" }).click();
  await expect(panel.getByText("你的回答：用内存配置").first()).toBeVisible(visible);

  await panel.getByRole("button", { name: /^改动 \d+$/ }).click();
  await expect(panel.getByRole("button", { name: /合并/ })).toBeVisible(visible);
  await panel.getByRole("button", { name: /合并/ }).click();
  // no success toast: the result shows in place
  await expect(panel.getByText("这次改动已经处理过了。")).toBeVisible(visible);
});
