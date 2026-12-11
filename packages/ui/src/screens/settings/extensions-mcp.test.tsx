import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, expect, test, vi } from "vitest";
import { Workbench } from "../../index.js";
let host: MockHost;
afterEach(() => {
  host?.dispose();
  MotionGlobalConfig.skipAnimations = false;
  vi.restoreAllMocks();
});
async function boot() {
  MotionGlobalConfig.skipAnimations = true;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(screen.getByRole("button", { name: /^Agents/ }));
  fireEvent.click(
    within(await screen.findByRole("article", { name: "Bob" })).getByRole("button", {
      name: "Bob",
    }),
  );
  fireEvent.click(await screen.findByRole("tab", { name: "能力" }));
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "智能体能力" })).getByRole("button", {
      name: "MCP",
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "管理项目 MCP" }));
}

test("saves a project server, binds a member, keeps identity on rename and refuses deletion until unbound", async () => {
  await boot();
  fireEvent.click(await screen.findByRole("button", { name: "添加 MCP 服务" }));
  const editor = within(await screen.findByRole("dialog", { name: "添加 MCP 服务" }));
  fireEvent.change(editor.getByRole("textbox", { name: "MCP 名称" }), {
    target: { value: "fixture" },
  });
  fireEvent.change(editor.getByRole("textbox", { name: "MCP 命令" }), {
    target: { value: "node" },
  });
  fireEvent.change(
    editor.getByRole("textbox", { name: "MCP 环境引用（目标名=来源名，每行一个）" }),
    { target: { value: "TOKEN=SOURCE_TOKEN" } },
  );
  fireEvent.click(editor.getByRole("button", { name: "保存 MCP" }));
  await waitFor(async () =>
    expect((await host.mcpServers()).find((s) => s.name === "fixture")).toMatchObject({
      definition: { env: { TOKEN: "SOURCE_TOKEN" } },
    }),
  );
  const projectServer = async (name: string) =>
    (await host.mcpServers()).find((s) => s.name === name);
  const saved = (await projectServer("fixture"))!;
  fireEvent.click(await screen.findByRole("checkbox", { name: "启用 MCP fixture" }));
  await waitFor(async () => expect((await projectServer("fixture"))?.enabled).toBe(false));
  fireEvent.click(screen.getByRole("checkbox", { name: "启用 MCP fixture" }));
  await waitFor(async () => expect((await projectServer("fixture"))?.enabled).toBe(true));
  fireEvent.click(screen.getByRole("button", { name: /^Agents/ }));
  fireEvent.click(
    within(await screen.findByRole("article", { name: "Bob" })).getByRole("button", {
      name: "Bob",
    }),
  );
  await screen.findByRole("heading", { name: "Bob" });
  fireEvent.click(screen.getByRole("tab", { name: "能力" }));
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "智能体能力" })).getByRole("button", {
      name: "MCP",
    }),
  );
  await userEvent.setup().click(await screen.findByRole("combobox", { name: "添加项目服务" }));
  fireEvent.click(await screen.findByRole("option", { name: "fixture" }));
  await waitFor(async () =>
    expect((await host.agents()).find((agent) => agent.id === "bob")?.mcp?.bindings).toEqual([
      { serverId: saved.id, enabled: true },
    ]),
  );
  fireEvent.click(screen.getByRole("button", { name: "管理项目 MCP" }));
  fireEvent.click(await screen.findByRole("button", { name: "MCP 操作：fixture" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "编辑" }));
  const rename = within(await screen.findByRole("dialog", { name: "编辑 MCP 服务" }));
  fireEvent.change(rename.getByRole("textbox", { name: "MCP 名称" }), {
    target: { value: "renamed" },
  });
  fireEvent.click(rename.getByRole("button", { name: "保存 MCP" }));
  await waitFor(async () => expect(await projectServer("renamed")).toMatchObject({ id: saved.id }));
  fireEvent.click(await screen.findByRole("button", { name: "MCP 操作：renamed" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "移除" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "移除" }));
  await screen.findByRole("alert");
  expect((await projectServer("renamed"))?.id).toBe(saved.id);
  const root = (await host.project())!.repoRoot;
  const view = await host.agentMcp("bob", root);
  expect(view.inventory.find((row) => row.id === saved.id)).toMatchObject({
    name: "renamed",
    effective: true,
  });
  await host.setAgentMcp("bob", { ...view.config, bindings: [] }, root, view.revision);
  fireEvent.click(await screen.findByRole("button", { name: "MCP 操作：renamed" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "移除" }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "移除" }));
  await waitFor(async () => expect(await projectServer("renamed")).toBeUndefined());
});
