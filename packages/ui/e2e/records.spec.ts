import { expect, test } from "@playwright/test";

import { drawer, openSeeded, sidebar, visible } from "./helpers.js";

const TITLE = "浏览器端到端记录";

test("记录表：adds a row and turns it into a linked task", async ({ page }) => {
  await openSeeded(page);

  await sidebar(page).getByRole("button", { name: /^需求/ }).click();
  await expect(page.getByRole("heading", { name: "需求" })).toBeVisible(visible);
  await expect(page.getByText("登录失败 3 次后出现图形验证码")).toBeVisible(visible);

  const count = page.getByText(/\d+ 条/);
  const before = Number(/\d+/.exec((await count.innerText()) ?? "")?.[0] ?? "0");
  await page.getByText("新增一行").click();
  await expect(page.getByText(`${before + 1} 条`)).toBeVisible(visible);

  const draft = page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: "标题: 未命名需求", exact: true }) });
  await draft.getByRole("button", { name: "标题: 未命名需求", exact: true }).click();
  await page.getByRole("textbox", { name: "标题", exact: true }).fill(TITLE);
  await page.getByRole("textbox", { name: "标题", exact: true }).press("Enter");
  const row = page.getByRole("row").filter({ hasText: TITLE });
  await expect(row.getByRole("button", { name: `标题: ${TITLE}`, exact: true })).toBeVisible(
    visible,
  );

  await row.hover();
  await row.getByRole("checkbox").check();
  await page.getByRole("button", { name: "转为任务", exact: true }).click();
  await expect(page.getByText("已转为任务")).toBeVisible(visible);
  await expect(drawer(page)).toBeVisible(visible);
  await expect(drawer(page).getByRole("heading", { name: TITLE })).toBeVisible(visible);
});
