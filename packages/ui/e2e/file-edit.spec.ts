import { expect, test } from "@playwright/test";

import { openSeeded, sidebar, visible } from "./helpers.js";

test("笔记：writes markdown where it is read and keeps it across tabs", async ({ page }) => {
  await openSeeded(page);

  await sidebar(page).getByRole("button", { name: "登录与账户 · 备忘", exact: true }).click();
  const doc = page.getByRole("textbox", { name: "笔记正文", exact: true });
  await expect(doc).toBeVisible(visible);
  await expect(doc).toContainText("备忘");
  // one surface: there is no preview/edit switch left to choose from
  await expect(page.getByText("仅预览")).toHaveCount(0);

  // Continue the canonical note through its accessible editor, without a fixed screen offset.
  await doc.click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
  await page.keyboard.type("登录失败超过 5 次锁定 10 分钟。");
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const host = (window as unknown as { host: import("@align/contracts").Host }).host;
        return host.readFile(".work/notes/auth.md");
      }),
    )
    .toContain("登录失败超过 5 次锁定 10 分钟。");
  await expect(page.getByRole("button", { name: "保存" })).toHaveCount(0);

  // the slash menu is how a block is chosen
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(page.getByText("任务列表")).toBeVisible(visible);
  await page.keyboard.press("Escape");

  // the file keeps what was written when the reader comes back to it
  await sidebar(page).getByRole("button", { name: "登录与账户 · 决策", exact: true }).click();
  await expect(page.getByRole("textbox", { name: /auth\.md/ })).toBeVisible(visible);
  await sidebar(page).getByRole("button", { name: "登录与账户 · 备忘", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "笔记正文", exact: true })).toContainText(
    "登录失败超过 5 次锁定 10 分钟。",
  );
});

test("文档：clicking and selecting preserve the reading position", async ({ page }) => {
  await openSeeded(page);
  const text = Array.from(
    { length: 70 },
    (_, index) =>
      `## 段落 ${index + 1}\n\n第 ${index + 1} 段内容用于点击拖选，请保留当前阅读位置。\n`,
  ).join("\n");
  await page.evaluate(async (text) => {
    const host = (window as unknown as { host: import("@align/contracts").Host }).host;
    await host.writeFile(".work/notes/auth.md", text);
  }, text);
  await sidebar(page).getByRole("button", { name: "登录与账户 · 备忘", exact: true }).click();
  const doc = page.getByRole("textbox", { name: "笔记正文", exact: true });
  await expect(doc).toBeVisible(visible);
  const anchor = doc.getByRole("heading", { name: "段落 50", exact: true });
  const paragraph = doc.getByText("第 50 段内容用于点击拖选，请保留当前阅读位置。", {
    exact: true,
  });
  await anchor.scrollIntoViewIfNeeded();
  await paragraph.click();
  await expect(anchor).toBeInViewport();
  await paragraph.dblclick();
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString().length ?? 0))
    .toBeGreaterThan(0);
  await expect(anchor).toBeInViewport();
  await paragraph.click();
  await expect(anchor).toBeInViewport();
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const host = (window as unknown as { host: import("@align/contracts").Host }).host;
        return host.readFile(".work/notes/auth.md");
      }),
    )
    .toBe(text);
});
