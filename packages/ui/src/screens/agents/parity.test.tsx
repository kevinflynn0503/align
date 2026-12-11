import { MockHost } from "@align/mock";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { Workbench } from "../../index.js";

let host: MockHost;
beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});
const card = (name: string) => within(screen.getByRole("article", { name }));
async function boot(prepare?: (h: MockHost) => Promise<void> | void) {
  localStorage.clear();
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 800, 600));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  host = new MockHost({ tickMs: 0, seeded: true });
  await prepare?.(host);
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(screen.getByRole("button", { name: /^Agents/ }));
  await screen.findByRole("heading", { name: "小队" });
}

it("searches cards and restores an archived Agent only after a successful save", async () => {
  await boot(async (h) => {
    for (const run of await h.runs())
      if (run.agentId === "bob" && (run.outcome === "running" || run.outcome === "waiting_human"))
        await h.stopRun(run.id);
    await h.updateAgent("bob", { archived: true });
  });
  expect(screen.queryByRole("article", { name: "Bob" })).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "搜索小队成员" }), {
    target: { value: "Cy" },
  });
  expect(screen.getByRole("article", { name: "Cy" })).toBeTruthy();
  expect(screen.queryByRole("article", { name: "Ada" })).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "搜索小队成员" }), {
    target: { value: "" },
  });
  fireEvent.click(screen.getByRole("combobox", { name: "成员范围" }));
  fireEvent.click(await screen.findByRole("option", { name: "已归档" }));
  expect(card("Bob").queryByRole("button", { name: "派一个任务" })).toBeNull();
  expect(card("Bob").queryByRole("button", { name: "私信" })).toBeNull();
  const update = vi
    .spyOn(host, "updateAgent")
    .mockRejectedValueOnce(new Error("restore unavailable"));
  fireEvent.click(card("Bob").getByRole("button", { name: "恢复智能体" }));
  await screen.findByText(/restore unavailable/);
  expect((await host.agents()).find((a) => a.id === "bob")?.archived).toBe(true);
  update.mockRestore();
  fireEvent.click(card("Bob").getByRole("button", { name: "恢复智能体" }));
  await waitFor(async () =>
    expect((await host.agents()).find((a) => a.id === "bob")?.archived).toBe(false),
  );
  fireEvent.click(screen.getByRole("combobox", { name: "成员范围" }));
  fireEvent.click(await screen.findByRole("option", { name: "当前成员" }));
  expect(await screen.findByRole("article", { name: "Bob" })).toBeTruthy();
});

it("duplicates nonsecret member configuration with one new stable ID across a refused save", async () => {
  await boot();
  const original = (await host.agents()).find((a) => a.id === "bob")!;
  fireEvent.click(card("Bob").getByRole("button", { name: "成员操作" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "复制智能体" }));
  const dialog = within(await screen.findByRole("dialog"));
  expect((dialog.getByRole("textbox", { name: "名字" }) as HTMLInputElement).value).toBe(
    "Bob 的副本",
  );
  const write = host.saveAgent.bind(host);
  const save = vi.spyOn(host, "saveAgent").mockRejectedValueOnce(new Error("save refused"));
  fireEvent.click(dialog.getByRole("button", { name: "创建" }));
  await dialog.findByRole("alert");
  const id = save.mock.calls[0]![0].id;
  expect(id).not.toBe(original.id);
  save.mockImplementation(write);
  fireEvent.click(dialog.getByRole("button", { name: "创建" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(save.mock.calls[1]![0].id).toBe(id);
  const agents = await host.agents();
  expect(agents.find((a) => a.id === original.id)).toEqual(original);
  expect(agents.find((a) => a.id === id)).toMatchObject({
    ...original,
    id,
    name: "Bob 的副本",
    archived: false,
  });
});

it("opens a real nonleader Conversation and reopens its history without routing to Task chat", async () => {
  await boot(async (h) => {
    const bob = (await h.agents()).find((a) => a.id === "bob")!;
    await h.saveAgent({ ...bob, id: "zoe", name: "Zoe" });
  });
  fireEvent.click(card("Zoe").getByRole("button", { name: "私信" }));
  await screen.findByRole("heading", { name: "与 Zoe 对话" });
  const root = host.state.project!.repoRoot;
  const view = (await host.listConversations(root))[0]!;
  expect(view.conversation.agentId).toBe("zoe");
  fireEvent.change(screen.getByRole("textbox", { name: "问题消息" }), {
    target: { value: "Explain this project" },
  });
  fireEvent.click(screen.getByRole("button", { name: "发送问题" }));
  await waitFor(async () =>
    expect(
      (await host.runs()).some(
        (r) => r.agentId === "zoe" && r.conversationId === view.conversation.id,
      ),
    ).toBe(true),
  );
  const task = (await host.tasks())[0]!;
  const run = (await host.runs()).find((r) => r.conversationId === view.conversation.id)!;
  act(() => {
    host.state.runs.set(run.id, { ...run, taskId: task.id });
    host.bus.emit("runs", [run.id]);
  });
  fireEvent.click(screen.getByRole("button", { name: "返回成员详情" }));
  await screen.findByRole("heading", { name: "Zoe" });
  fireEvent.click(screen.getByRole("tab", { name: "工作" }));
  fireEvent.click(
    await within(screen.getByRole("region", { name: "运行" })).findByRole("button", {
      name: new RegExp(task.title),
    }),
  );
  await screen.findByRole("heading", { name: "与 Zoe 对话" });
  expect(screen.queryByRole("complementary", { name: "运行详情" })).toBeNull();
  expect((await host.listConversations(root)).map((v) => v.conversation.id)).toEqual([
    view.conversation.id,
  ]);
});

it("binds Skills and MCP through confirmed saves, exposes check errors and reaches the single library", async () => {
  await boot(async (h) => {
    h.state.files.set(
      ".agents/skills/review/SKILL.md",
      "---\nname: review\ndescription: Review code\n---\nReview.",
    );
    await h.saveMcpServer(
      {
        name: "docs",
        definition: { transport: "stdio", command: "docs-server", args: [], env: {} },
        enabled: true,
      },
      h.state.project!.repoRoot,
    );
  });
  fireEvent.click(card("Bob").getByRole("button", { name: "Bob" }));
  await screen.findByRole("heading", { name: "Bob" });
  fireEvent.click(screen.getByRole("tab", { name: "能力" }));
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "智能体能力" })).getByRole("button", {
      name: "Skills",
    }),
  );
  const update = vi.spyOn(host, "updateAgent").mockRejectedValueOnce(new Error("binding refused"));
  fireEvent.click(await screen.findByRole("checkbox", { name: "review" }));
  await screen.findByText(/binding refused/);
  expect((await host.agents()).find((a) => a.id === "bob")?.skills ?? []).toEqual([]);
  update.mockRestore();
  fireEvent.click(screen.getByRole("checkbox", { name: "review" }));
  await waitFor(async () =>
    expect((await host.agents()).find((a) => a.id === "bob")?.skills).toEqual([
      ".agents/skills/review",
    ]),
  );
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "智能体能力" })).getByRole("button", {
      name: "MCP",
    }),
  );
  fireEvent.click(await screen.findByRole("combobox", { name: "添加项目服务" }));
  fireEvent.click(await screen.findByRole("option", { name: "docs" }));
  await waitFor(async () =>
    expect((await host.agents()).find((a) => a.id === "bob")?.mcp?.bindings).toEqual([
      { serverId: (await host.mcpServers()).find((s) => s.name === "docs")!.id, enabled: true },
    ]),
  );
  // Bob also inherits its CLI's own servers; every check reports the timeout.
  vi.spyOn(host, "checkMcpServer").mockResolvedValue({
    name: "docs",
    status: "error",
    checkedAt: new Date().toISOString(),
    error: "timeout",
  });
  fireEvent.click(screen.getAllByRole("button", { name: "检查 MCP" }).at(-1)!);
  await screen.findAllByText(/MCP 检查超时/);
  fireEvent.click(screen.getByRole("button", { name: "解绑" }));
  await waitFor(async () =>
    expect((await host.agents()).find((a) => a.id === "bob")?.mcp?.bindings).toEqual([]),
  );
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "智能体能力" })).getByRole("button", {
      name: "Skills",
    }),
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "review" }));
  await waitFor(async () =>
    expect((await host.agents()).find((a) => a.id === "bob")?.skills ?? []).toEqual([]),
  );
  fireEvent.click(screen.getByRole("button", { name: "打开 Skill 用户库" }));
  await screen.findByRole("heading", { name: "Skills" });
});

it("keeps a busy member active until its execution is stopped and archiving is confirmed", async () => {
  await boot();
  const user = userEvent.setup(),
    write = host.updateAgent.bind(host);
  const update = vi
    .spyOn(host, "updateAgent")
    .mockRejectedValueOnce(new Error("Agent has an active execution; stop it before archiving"));
  fireEvent.click(card("Cy").getByRole("button", { name: "成员操作" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "归档智能体" }));
  const dialog = within(await screen.findByRole("dialog"));
  fireEvent.click(dialog.getByRole("button", { name: "确认归档" }));
  await dialog.findByRole("alert");
  expect((await host.agents()).find((a) => a.id === "cy")?.archived).toBe(false);
  await user.click(dialog.getByRole("button", { name: "取消" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(card("Cy").getByRole("button", { name: "Cy" }));
  await screen.findByRole("heading", { name: "Cy" });
  fireEvent.click(screen.getByRole("tab", { name: "工作" }));
  fireEvent.click(await screen.findByRole("button", { name: "停止执行" }));
  await waitFor(async () =>
    expect(
      (await host.runs())
        .filter((r) => r.agentId === "cy")
        .every((r) => r.outcome !== "running" && r.outcome !== "waiting_human"),
    ).toBe(true),
  );
  update.mockImplementation(write);
  fireEvent.click(screen.getByRole("button", { name: "返回小队" }));
  await screen.findByRole("heading", { name: "小队" });
  fireEvent.click(card("Cy").getByRole("button", { name: "成员操作" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "归档智能体" }));
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", { name: "确认归档" }),
  );
  await waitFor(async () =>
    expect((await host.agents()).find((a) => a.id === "cy")?.archived).toBe(true),
  );
});
