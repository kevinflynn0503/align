import { expect, test, type Page } from "@playwright/test";

import { openSeeded, sidebar, visible } from "./helpers.js";

const NOTE = "登录备忘";
const OTHER = "验证码备忘";

type TestHost = import("@align/contracts").Host;

/** The stored markdown of a note, read straight from the Host. */
const stored = (page: Page, title: string) =>
  page.evaluate(async (title) => {
    const host = (window as unknown as { host: TestHost }).host;
    const root = (await host.project())!.repoRoot;
    const note = (await host.listProjectNotes!(root)).find((item) => item.title === title)!;
    return host.readProjectContent!(note.path, root);
  }, title);

async function openNote(page: Page, title: string) {
  const list = page.getByRole("navigation", { name: "笔记列表", exact: true });
  await list.getByRole("button", { name: new RegExp(`^${title} \\d`) }).click();
  const doc = page.getByRole("textbox", { name: "笔记正文", exact: true });
  await expect(doc.getByRole("heading", { name: title, exact: true })).toBeVisible(visible);
  return doc;
}

test("笔记：writes markdown where it is read and keeps it across notes", async ({ page }) => {
  await openSeeded(page);

  await sidebar(page).getByRole("button", { name: "笔记", exact: true }).click();
  const doc = await openNote(page, NOTE);
  await expect(doc).toContainText("限流用 Redis");
  // one surface: there is no preview/edit switch left to choose from
  await expect(page.getByText("仅预览")).toHaveCount(0);

  // Continue the canonical note through its accessible editor, without a fixed screen offset.
  await doc.click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
  await page.keyboard.type("登录失败超过 5 次锁定 10 分钟。");
  await expect.poll(() => stored(page, NOTE)).toContain("登录失败超过 5 次锁定 10 分钟。");
  await expect(page.getByRole("button", { name: "保存" })).toHaveCount(0);

  // the slash menu is how a block is chosen
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(page.getByText("任务列表")).toBeVisible(visible);
  await page.keyboard.press("Escape");

  // the note keeps what was written when the reader comes back to it
  await openNote(page, OTHER);
  const back = await openNote(page, NOTE);
  await expect(back).toContainText("登录失败超过 5 次锁定 10 分钟。");
});

test("文档：clicking and selecting preserve the reading position", async ({ page }) => {
  await openSeeded(page);
  const text = Array.from(
    { length: 70 },
    (_, index) =>
      `## 段落 ${index + 1}\n\n第 ${index + 1} 段内容用于点击拖选，请保留当前阅读位置。\n`,
  ).join("\n");
  await page.evaluate(async (text) => {
    const host = (window as unknown as { host: TestHost }).host;
    const root = (await host.project())!.repoRoot;
    const note = (await host.listProjectNotes!(root)).find((item) => item.title === "登录备忘")!;
    await host.writeProjectContent!(
      note.path,
      text,
      root,
      await host.readProjectContent!(note.path, root),
    );
  }, text);
  await sidebar(page).getByRole("button", { name: "笔记", exact: true }).click();
  const list = page.getByRole("navigation", { name: "笔记列表", exact: true });
  await list.getByRole("button", { name: new RegExp(`^${OTHER} \\d`) }).click();
  await list.getByRole("button", { name: /^段落 1 \d/ }).click();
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
  await expect.poll(() => stored(page, "段落 1")).toBe(text);
});
