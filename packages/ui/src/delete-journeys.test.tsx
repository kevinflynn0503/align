import type { AgentMcpConfig } from "@align/contracts";
import { MockHost } from "@align/mock";
import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Workbench } from "./index.js";

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

async function boot() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  render(<Workbench host={host} />);
  return within(await screen.findByRole("complementary", { name: "项目导航" }));
}

const dialog = async () => within(await screen.findByRole("dialog"));
const menuItem = async (name: string) => within(await screen.findByRole("menu")).getByText(name);

describe("deleting a personal app", () => {
  it("asks first, then lands on the next app, and on the chat when none is left", async () => {
    const sidebar = await boot();
    const [first, second] = (await host.personalApps!()).map((a) => a.manifest);
    fireEvent.click(sidebar.getByRole("button", { name: first!.title }));
    fireEvent.click(await screen.findByRole("button", { name: "删除个人应用" }));
    let ask = await dialog();
    expect(ask.getByText(new RegExp(first!.title))).toBeTruthy();
    expect(ask.getByText(/无法撤销/)).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await host.personalApps!()).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "删除个人应用" }));
    ask = await dialog();
    fireEvent.click(ask.getByRole("button", { name: "删除" }));
    await waitFor(async () => expect(await host.personalApps!()).toHaveLength(1));
    expect(await screen.findByRole("heading", { level: 1, name: second!.title })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "删除个人应用" }));
    fireEvent.click((await dialog()).getByRole("button", { name: "删除" }));
    await waitFor(async () => expect(await host.personalApps!()).toHaveLength(0));
    expect(await screen.findByLabelText("选择要附加的文件")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "删除个人应用" })).toBeNull();
  });
});

describe("deleting a task from its own page", () => {
  it("closes the page the way closing does, not leaving an empty detail behind", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "# 桌面外壳" }));
    fireEvent.click(await screen.findByText("侧栏折叠状态持久化"));
    fireEvent.click(await screen.findByRole("button", { name: "独立页面打开" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "独立页面打开" })).toBeNull());
    fireEvent.click(await screen.findByRole("button", { name: /更多/ }));
    fireEvent.click(await menuItem("删除任务"));
    fireEvent.click((await dialog()).getByRole("button", { name: "删除" }));

    await waitFor(async () =>
      expect((await host.tasks()).some((t) => t.id === "t-sidebar-persist")).toBe(false),
    );
    await screen.findByRole("heading", { name: "桌面外壳" });
    expect(screen.queryByText("侧栏折叠状态持久化")).toBeNull();
  });
});

describe("memory delete", () => {
  it("asks before deleting a memory and leaves it alone on cancel", async () => {
    const sidebar = await boot();
    const memory = (await host.globalMemories!())[0]!;
    fireEvent.click(sidebar.getByRole("button", { name: /^记忆/ }));
    const remove = await screen.findByRole("button", { name: `删除 ${memory.title}` });
    fireEvent.click(remove);
    let ask = await dialog();
    expect(ask.getByText(new RegExp(memory.title))).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await host.globalMemories!()).some((m) => m.id === memory.id)).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: `删除 ${memory.title}` }));
    ask = await dialog();
    fireEvent.click(ask.getByRole("button", { name: "删除" }));
    await waitFor(async () =>
      expect((await host.globalMemories!()).some((m) => m.id === memory.id)).toBe(false),
    );
  });
});

describe("removing an MCP server", () => {
  it("names the server and how many members use it before removing", async () => {
    const sidebar = await boot();
    const root = (await host.project())!.repoRoot;
    const server = await host.saveMcpServer!(
      {
        name: "docs-search",
        enabled: true,
        definition: { transport: "http", url: "https://x.test/mcp", headers: {} },
      },
      root,
    );
    const view = await host.agentMcp!("bob", root);
    const config: AgentMcpConfig = {
      ...view.config,
      bindings: [{ serverId: server.id, enabled: true }],
    };
    await host.setAgentMcp!("bob", config, root, view.revision);

    fireEvent.click(sidebar.getByRole("button", { name: /^Agents/ }));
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
    fireEvent.click(await screen.findByRole("button", { name: "MCP 操作：docs-search" }));
    fireEvent.click(await menuItem("移除"));
    const ask = await dialog();
    expect(ask.getByText(/docs-search/)).toBeTruthy();
    expect(ask.getByText(/有 1 位成员正在使用它/)).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "取消" }));
    expect((await host.mcpServers!()).some((m) => m.id === server.id)).toBe(true);
  });
});

describe("archiving the coordinator", () => {
  const archiveFromSquad = async (name: string) => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: /^Agents/ }));
    await screen.findByRole("heading", { name: "小队" });
    const tile = within(within(screen.getByRole("main")).getByRole("article", { name }));
    fireEvent.click(tile.getByRole("button", { name: "成员操作" }));
    fireEvent.click(await menuItem("归档智能体"));
    return dialog();
  };

  it("makes the person pick a successor, who becomes coordinator before the archive", async () => {
    const ask = await archiveFromSquad("Ada");
    const confirm = ask.getByRole("button", { name: "确认归档" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    await userEvent.click(ask.getByLabelText("接任总负责"));
    await userEvent.click(await screen.findByRole("option", { name: "Bob", hidden: true }));
    fireEvent.click(ask.getByRole("button", { name: "确认归档" }));

    await waitFor(async () => expect((await host.project())?.coordinatorId).toBe("bob"));
    await waitFor(async () =>
      expect((await host.agents()).find((a) => a.id === "ada")?.archived).toBe(true),
    );
  });

  it("archives an ordinary member with a plain confirm and leaves the coordinator", async () => {
    const ask = await archiveFromSquad("Bob");
    expect(ask.queryByLabelText("接任总负责")).toBeNull();
    fireEvent.click(ask.getByRole("button", { name: "确认归档" }));
    await waitFor(async () =>
      expect((await host.agents()).find((a) => a.id === "bob")?.archived).toBe(true),
    );
    expect((await host.project())?.coordinatorId).toBe("ada");
  });
});

describe("deleting a channel from its own page", () => {
  it("deletes from the header menu and lands on the project overview", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "# 桌面外壳" }));
    await screen.findByRole("heading", { name: "桌面外壳" });
    fireEvent.click(screen.getByRole("button", { name: "更多" }));
    fireEvent.click(await menuItem("删除频道"));
    const ask = await dialog();
    expect(ask.getByText(/个任务/)).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "删除" }));

    await waitFor(async () =>
      expect((await host.areas()).some((a) => a.title === "桌面外壳")).toBe(false),
    );
    await waitFor(() => expect(screen.queryByRole("heading", { name: "桌面外壳" })).toBeNull());
    expect(sidebar.queryByRole("button", { name: "# 桌面外壳" })).toBeNull();
  });
});

describe("deleting from the work tree", () => {
  it("removes a task from its row, after the same confirmation as elsewhere", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "# 桌面外壳" }));
    await screen.findByText("侧栏折叠状态持久化");
    fireEvent.click(screen.getByRole("button", { name: "侧栏折叠状态持久化 的选项" }));
    fireEvent.click(await menuItem("删除任务"));
    const ask = await dialog();
    expect(ask.getByText(/侧栏折叠状态持久化/)).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "删除" }));
    await waitFor(async () =>
      expect((await host.tasks()).some((t) => t.id === "t-sidebar-persist")).toBe(false),
    );
    await waitFor(() => expect(screen.queryByText("侧栏折叠状态持久化")).toBeNull());
  });
});

describe("cleaning merged workspaces", () => {
  it("only cleans after the person confirms", async () => {
    const sidebar = await boot();
    const clean = vi.spyOn(host, "cleanWorkspaces");
    fireEvent.click(sidebar.getByRole("button", { name: "Align" }));
    fireEvent.click(await screen.findByRole("button", { name: "执行工作区" }));
    fireEvent.click(await screen.findByRole("button", { name: "清理已合并" }));
    let ask = await dialog();
    fireEvent.click(ask.getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(clean).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "清理已合并" }));
    ask = await dialog();
    expect(ask.getByText(/个已合并的工作区目录/)).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "清理" }));
    await waitFor(() => expect(clean).toHaveBeenCalledTimes(1));
  });
});

describe("editing a pinned web page", () => {
  it("saves the edit onto the same pin and keeps the order", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "# 桌面外壳" }));
    await screen.findByRole("heading", { name: "桌面外壳" });
    const pin = async (title: string) => {
      fireEvent.click(screen.getByRole("button", { name: "置顶" }));
      fireEvent.click(await screen.findByText("置顶外部网页或监控链接…"));
      const form = await dialog();
      fireEvent.change(form.getByPlaceholderText(/监控面板/), { target: { value: title } });
      fireEvent.change(form.getByPlaceholderText("https://..."), {
        target: { value: `https://${title}.test` },
      });
      fireEvent.click(form.getByRole("button", { name: "置顶到顶栏" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    };
    await pin("alpha");
    await pin("beta");
    const before = (await host.channelPins!()).map((p) => p.id);
    const [alpha] = (await host.channelPins!()).filter((p) => p.title === "alpha");

    fireEvent.click(await screen.findByRole("button", { name: "编辑置顶 alpha" }));
    const form = await dialog();
    expect((form.getByPlaceholderText("https://...") as HTMLInputElement).value).toBe(
      "https://alpha.test",
    );
    fireEvent.change(form.getByPlaceholderText(/监控面板/), { target: { value: "gamma" } });
    fireEvent.click(form.getByRole("button", { name: "保存" }));

    await waitFor(async () =>
      expect((await host.channelPins!()).find((p) => p.id === alpha!.id)?.title).toBe("gamma"),
    );
    expect((await host.channelPins!()).map((p) => p.id)).toEqual(before);
  });
});

describe("deleting an annotation", () => {
  it("deletes at once and offers an undo that brings the same note back", async () => {
    const sidebar = await boot();
    const path = "docs/api/captcha.md";
    const saved = await host.saveAnnotation({
      path,
      quote: "captcha",
      comment: "先别删",
      author: "human",
      taskId: null,
    });
    fireEvent.click(sidebar.getByRole("button", { name: "Align" }));
    fireEvent.click(await screen.findByRole("button", { name: /^上下文/ }));
    const dir = within(await screen.findByRole("complementary", { name: "上下文目录" }));
    fireEvent.click(await dir.findByRole("button", { name: "captcha.md" }));
    fireEvent.click(await screen.findByRole("button", { name: /批注 · \d+/ }));

    fireEvent.click(await screen.findByRole("button", { name: "删除批注" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(async () =>
      expect((await host.annotations()).some((a) => a.id === saved.id)).toBe(false),
    );
    fireEvent.click(await screen.findByRole("button", { name: "撤销删除批注" }));
    await waitFor(async () =>
      expect((await host.annotations()).find((a) => a.id === saved.id)?.comment).toBe("先别删"),
    );
    expect(await screen.findByText("先别删")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "撤销删除批注" })).toBeNull();
  });
});
