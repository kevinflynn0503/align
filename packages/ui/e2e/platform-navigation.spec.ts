import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { openSeeded, sidebar } from "./helpers.js";

async function capture(page: Page, info: TestInfo, name: string): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true, animations: "disabled", caret: "hide" });
  await info.attach(name, { path, contentType: "image/png" });
}

test("the project team has one entry, keeps profiles and capabilities reachable, and opens shared Skills", async ({
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openSeeded(page);
  const sample = await page.evaluate(async () => {
    const host = (window as unknown as { host: import("@align/contracts").Host }).host;
    const root = (await host.project())!.repoRoot;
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
    return { agent: member.name, skill: skill.item.name };
  });
  await sidebar(page)
    .getByRole("button", { name: /^Agents/ })
    .click();
  await expect(page.getByRole("heading", { name: "小队", exact: true })).toBeVisible();
  const card = page.getByRole("article", { name: sample.agent, exact: true });
  await expect(card).toBeVisible();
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
  await expect(page.getByRole("combobox", { name: "模型", exact: true })).toBeVisible();
  await capture(page, info, "member-settings");
  await sidebar(page).getByRole("button", { name: "Skills", exact: true }).click();
  const skill = page.getByRole("button", { name: new RegExp(`^打开 Skill：${sample.skill}`) });
  await expect(skill).toBeVisible();
  await capture(page, info, "skill-cards");
  await skill.click();
  await expect(page.getByRole("button", { name: "返回 Skills", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "编辑文件", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "编辑 Skill 文件", exact: true })).toHaveValue(
    /name: platform-review/,
  );
});

test("platform pages expose native discovery, CLI runtimes and the project settings directly", async ({
  page,
}, info) => {
  await openSeeded(page);
  await sidebar(page)
    .getByRole("button", { name: /^Agents/ })
    .click();
  await page
    .getByRole("article", { name: "Ada", exact: true })
    .getByRole("button", { name: "Ada", exact: true })
    .click();
  await page
    .getByRole("tablist", { name: "智能体详情", exact: true })
    .getByRole("tab", { name: "能力", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "智能体能力", exact: true })
    .getByRole("button", { name: "MCP", exact: true })
    .click();
  await page.getByRole("button", { name: "管理项目 MCP", exact: true }).click();
  await page.getByRole("button", { name: "扫描本机", exact: true }).click();
  const mcp = page.getByRole("dialog", { name: "扫描本机 MCP", exact: true });
  await expect(mcp).toBeVisible();
  await expect(mcp.getByRole("button", { name: "重新扫描", exact: true })).toBeEnabled();
  await capture(page, info, "mcp-discovery");
  await mcp.getByRole("button", { name: "在小队中配置", exact: true }).click();
  await expect(page.getByRole("heading", { name: "小队", exact: true })).toBeVisible();
  await sidebar(page).getByRole("button", { name: "Skills", exact: true }).click();
  await page.getByRole("button", { name: "扫描本机", exact: true }).click();
  const skills = page.getByRole("dialog", { name: "扫描本机 Skills", exact: true });
  await expect(skills.getByRole("combobox", { name: "选择 CLI", exact: true })).toBeVisible();
  await capture(page, info, "skill-discovery");
  await skills.getByRole("button", { name: "取消", exact: true }).click();
  await sidebar(page).getByRole("button", { name: "设置", exact: true }).click();
  const settings = page.getByRole("navigation", { name: "设置分类", exact: true });
  await settings.getByRole("button", { name: "CLI", exact: true }).click();
  await expect(page.getByRole("button", { name: "检查全部", exact: true })).toBeVisible();
  await capture(page, info, "runtime-machine");
  await settings.getByRole("button", { name: "项目", exact: true }).click();
  await expect(page.getByRole("radiogroup").getByRole("radio", { name: "合并提交" })).toBeChecked();
  await capture(page, info, "project-settings");
});

test("Notes text actions create a saved note, open web import and preserve it after invalid PDF import", async ({
  page,
}, info) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await openSeeded(page);
  await sidebar(page).getByRole("button", { name: "笔记", exact: true }).click();
  const notes = page.getByRole("navigation", { name: "笔记列表", exact: true });
  await notes.getByRole("button", { name: "新建", exact: true }).click();
  await page.getByRole("menuitem", { name: /^文档/ }).click();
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
