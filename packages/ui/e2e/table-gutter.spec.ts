import { expect, test } from "@playwright/test";

import { chooseSegment, openSeeded, sidebar } from "./helpers.js";

// Geometry literals are not acceptance criteria; selection and editing remain observable.
for (const name of ["需求", "缺陷", "工作"]) {
  test(name + ": selection controls remain keyboard reachable", async ({ page }) => {
    await openSeeded(page);
    await sidebar(page)
      .getByRole("button", { name: new RegExp("^" + name) })
      .click();
    await page.getByRole("heading", { name, exact: true }).waitFor();
    if (name === "工作") await chooseSegment(page, "表格");
    const table = page.getByRole("table");
    const row = table
      .getByRole("row")
      .filter({ has: page.getByRole("checkbox", { name: "选择", exact: true }) })
      .first();
    const checkbox = row.getByRole("checkbox", { name: "选择", exact: true });
    await row.hover();
    await checkbox.check();
    await expect(checkbox).toBeChecked();
    await checkbox.uncheck();
    await expect(checkbox).not.toBeChecked();
    const bounds = (await checkbox.boundingBox())!;
    await page.mouse.move(bounds.x, bounds.y);
    await page.mouse.down();
    await page.mouse.move(bounds.x, bounds.y + bounds.height * 1.5, { steps: 5 });
    await page.mouse.up();
    await expect(checkbox).not.toBeChecked();
    await row.getByRole("button").first().focus();
    await page.keyboard.press("Shift+Tab");
    await expect(checkbox).toBeFocused();
    await page.keyboard.press("Space");
    await expect(checkbox).toBeChecked();
    await page.keyboard.press("Space");
    await expect(checkbox).not.toBeChecked();
  });
}

test("long values and multiline editors preserve keyboard commit and cancel in small viewports", async ({
  page,
}) => {
  await openSeeded(page);
  const long = "A long option without a useful short name ".repeat(20).trim();
  const id = await page.evaluate(async (option) => {
    const host = (window as unknown as { host: import("@align/contracts").Host }).host;
    const table = (await host.tables()).find((entry) => entry.id === "requirements")!;
    await host.saveTable({
      id: table.id,
      title: table.title,
      columns: [
        { key: "title", label: "标题", type: "text" },
        {
          key: "choice",
          label: "Choice",
          type: "select",
          options: ["Short", ...Array.from({ length: 40 }, (_, i) => "Option " + i), option],
        },
        { key: "desc", label: "描述", type: "text" },
      ],
    });
    const row = table.rows[0]!;
    await host.saveRow(table.id, {
      id: row.id,
      values: { title: "Long-value row", choice: "Short", desc: option },
    });
    return row.id;
  }, long);
  const values = () =>
    page.evaluate(async (rowId) => {
      const host = (window as unknown as { host: import("@align/contracts").Host }).host;
      return (await host.tables())
        .find((table) => table.id === "requirements")!
        .rows.find((row) => row.id === rowId)!.values;
    }, id);
  await sidebar(page).getByRole("button", { name: /^需求/ }).click();
  const row = page
    .getByRole("row")
    .filter({ has: page.getByRole("checkbox", { name: "选择", exact: true }) })
    .first();
  await row.getByRole("button", { name: "标题: Long-value row", exact: true }).click();
  const title = page.getByRole("textbox", { name: "标题", exact: true });
  await title.fill(long);
  await title.press("Enter");
  await expect.poll(async () => (await values()).title).toBe(long);
  await row.getByRole("button", { name: "Short", exact: true }).click();
  await page.getByRole("menu").getByRole("menuitem", { name: long, exact: true }).click();
  await expect.poll(async () => (await values()).choice).toBe(long);
  const description = row.getByRole("button", { name: /^描述: A long option/ });
  await description.click();
  const editor = page.getByRole("textbox", { name: "描述", exact: true });
  await editor.fill(long + "\n" + long + "\n" + long);
  await editor.press("Escape");
  await expect(editor).not.toBeVisible();
  expect((await values()).desc).toBe(long);
  await page.setViewportSize({ width: 1000, height: 640 });
  await description.click();
  await editor.fill("First line\nSecond line");
  await editor.press("Enter");
  await expect.poll(async () => (await values()).desc).toBe("First line\nSecond line");
  await row.getByRole("button", { name: "描述: First line Second line", exact: true }).click();
  await expect(editor).toHaveValue("First line\nSecond line");
});
