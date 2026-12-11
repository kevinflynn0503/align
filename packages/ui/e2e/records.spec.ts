import { expect, test } from "@playwright/test";

import { drawer, openSeeded, visible } from "./helpers.js";

const TITLE = "浏览器端到端记录";

test("记录：adds a task inline in a channel's work tree and opens it in its detail", async ({
  page,
}) => {
  await openSeeded(page);
  await expect(page.getByText("加短信验证码")).toBeVisible(visible);

  const input = page.getByRole("textbox", { name: /在 #登录与账户 添加新任务/ });
  await input.fill(TITLE);
  await input.press("Enter");

  await expect(drawer(page)).toBeVisible(visible);
  await expect(drawer(page).getByRole("heading", { name: TITLE })).toBeVisible(visible);
  const stored = () =>
    page.evaluate(async (title) => {
      const host = (window as unknown as { host: import("@align/contracts").Host }).host;
      return (await host.tasks()).find((task) => task.title === title)?.areaId;
    }, TITLE);
  await expect.poll(stored).toBe("auth");
});
