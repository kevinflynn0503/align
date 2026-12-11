import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { chooseSegment, openSeeded, sidebar } from "./helpers.js";

async function capture(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: "disabled", caret: "hide" });
  await info.attach(name, { path, contentType: "image/png" });
}

async function openUtility(page: Page, name: "设置" | "运行时" | "统计") {
  await sidebar(page).getByRole("button", { name: "Align", exact: true }).click();
  await page.getByRole("menuitem", { name, exact: name !== "设置" }).click();
}
async function openExtension(page: Page, name: "Skills" | "MCP") {
  await openUtility(page, "设置");
  await page
    .getByRole("navigation", { name: "设置分类", exact: true })
    .getByRole("button", { name: /^扩展/ })
    .click();
  await page
    .getByRole("button", {
      name: name === "Skills" ? "打开 Skills 库" : "管理项目 MCP",
      exact: true,
    })
    .click();
}

test("the project team has one entry, keeps profiles and capabilities reachable, and opens shared Skills", async ({
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openSeeded(page);
  const sample = await page.evaluate(async () => {
    const host = (window as unknown as { host: import("@align/contracts").Host }).host;
    const root = (await host.project())!.repoRoot;
    const configuration = await host.projectConfiguration!(root);
    await host.saveProjectNavigation!(
      {
        expectedRevision: configuration.navigation.revision,
        items: configuration.navigation.items.map((item) => ({ id: item.id, visible: false })),
      },
      root,
    );
    const member = (await host.agents()).find((agent) => !agent.archived)!;
    await host.updateAgent(
      member.id,
      { description: "协调项目方向，拆解工作并跟进团队进展。" },
      root,
    );
    const skill = await host.addSkill!({
      kind: "manual",
      files: [
        {
          op: "put",
          path: "SKILL.md",
          content:
            "---\nname: platform-review\ndescription: 检查平台入口与卡片导航。\n---\n读取当前页面，确认详情入口可用。\n",
        },
      ],
    });
    return {
      agent: member.name,
      skill: skill.item.name,
      navigation: configuration.navigation.items,
    };
  });
  const team = page.getByRole("navigation", { name: "小队", exact: true });
  await team.getByRole("button", { name: "小队", exact: true }).click();
  const card = page.getByRole("article", { name: sample.agent, exact: true });
  await expect(card).toBeVisible();
  await page.evaluate(async (items) => {
    const host = (window as unknown as { host: import("@align/contracts").Host }).host;
    const root = (await host.project())!.repoRoot;
    const current = await host.projectConfiguration!(root);
    await host.saveProjectNavigation!(
      { expectedRevision: current.navigation.revision, items },
      root,
    );
  }, sample.navigation);
  await expect(sidebar(page).getByRole("button", { name: "笔记", exact: true })).toBeVisible();
  await capture(page, info, "team-cards");
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 1000, height: 760 });
  await capture(page, info, "team-cards-narrow");
  if (viewport) await page.setViewportSize(viewport);
  await card.getByRole("button", { name: sample.agent, exact: true }).click();
  await expect(page.getByRole("heading", { name: sample.agent, exact: true })).toBeVisible();
  await capture(page, info, "member-overview");
  const tabs = page.getByRole("tablist", { name: "智能体详情", exact: true });
  await tabs.getByRole("tab", { name: "能力", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "智能体指令", exact: true })).toBeVisible();
  await capture(page, info, "member-capabilities");
  await tabs.getByRole("tab", { name: "设置", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "名字", exact: true })).toBeVisible();
  await capture(page, info, "member-settings");
  await openExtension(page, "Skills");
  const skill = page.getByRole("button", { name: `打开 Skill：${sample.skill}`, exact: true });
  await expect(skill).toBeVisible();
  await capture(page, info, "skill-cards");
  await skill.click();
  await expect(page.getByRole("button", { name: "返回 Skills", exact: true })).toBeVisible();
  await chooseSegment(page, "文件");
  await chooseSegment(page, "编辑");
  await expect(page.getByRole("textbox", { name: "编辑 Skill 文件", exact: true })).toHaveValue(
    /name: platform-review/,
  );
});

test("platform pages expose native discovery, runtimes and project statistics directly", async ({
  page,
}, info) => {
  await openSeeded(page);
  await openExtension(page, "MCP");
  await page.getByRole("button", { name: "扫描本机", exact: true }).click();
  const mcp = page.getByRole("dialog", { name: "扫描本机 MCP", exact: true });
  await expect(mcp).toBeVisible();
  await expect(mcp.getByRole("button", { name: "重新扫描", exact: true })).toBeEnabled();
  await capture(page, info, "mcp-discovery");
  await mcp.getByRole("button", { name: "在小队中配置", exact: true }).click();
  await expect(page.getByRole("heading", { name: "小队", exact: true })).toBeVisible();
  await openExtension(page, "Skills");
  await page.getByRole("button", { name: "扫描本机", exact: true }).click();
  const skills = page.getByRole("dialog", { name: "扫描本机 Skills", exact: true });
  await expect(skills.getByRole("combobox", { name: "选择 CLI", exact: true })).toBeVisible();
  await capture(page, info, "skill-discovery");
  await skills.getByRole("button", { name: "取消", exact: true }).click();
  await openUtility(page, "运行时");
  await expect(page.getByRole("button", { name: /查看 .* 的运行环境/ })).toBeVisible();
  await capture(page, info, "runtime-machine");
  await openUtility(page, "统计");
  await expect(page.getByRole("tab", { name: "用量", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("combobox", { name: "统计时间范围", exact: true }).selectOption("7");
  await page.getByRole("tab", { name: "错误", exact: true }).click();
  await expect(page.getByRole("tabpanel")).toBeVisible();
  await capture(page, info, "statistics-errors");
});

test("Notes text actions create a saved note, open web import and preserve it after invalid PDF import", async ({
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openSeeded(page);
  await sidebar(page).getByRole("button", { name: "笔记", exact: true }).click();
  const notes = page.getByRole("navigation", { name: "笔记列表", exact: true });
  await notes.getByRole("button", { name: "新建笔记", exact: true }).click();
  const editor = page.getByRole("textbox", { name: "笔记正文", exact: true });
  await expect(editor).toBeEditable();
  await editor.fill("平台回归记录：导入失败也要保留这段笔记。");
  const saved = () =>
    page.evaluate(async () => {
      const host = (window as unknown as { host: import("@align/contracts").Host }).host;
      const root = (await host.project())!.repoRoot;
      return Promise.all(
        (await host.listProjectNotes!(root)).map(async (note) => ({
          id: note.id,
          body: await host.readProjectContent!(note.path, root),
        })),
      );
    });
  await expect
    .poll(async () => (await saved()).some((note) => note.body?.includes("平台回归记录")))
    .toBe(true);
  const before = await saved();
  await notes.getByRole("button", { name: "导入网页", exact: true }).click();
  const form = page.getByRole("dialog", { name: "导入网页", exact: true });
  await form
    .getByRole("textbox", { name: "网页地址", exact: true })
    .fill("https://example.com/guide");
  await form.getByRole("button", { name: "取消", exact: true }).click();
  await expect(form).toBeHidden();
  const picker = page.waitForEvent("filechooser");
  await notes.getByRole("button", { name: "导入 PDF", exact: true }).click();
  await (
    await picker
  ).setFiles({
    name: "invalid.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("This is not a PDF"),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(editor).toContainText("平台回归记录：导入失败也要保留这段笔记。");
  await expect.poll(saved).toEqual(before);
  await expect(notes.getByRole("button", { name: "导入 PDF", exact: true })).toBeEnabled();
  await capture(page, info, "notes-dark-import-failure");
});
