import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { Workbench } from "../../index.js";

/* The Agent screen: workstations that read the live run, and the editor behind them. */

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

const tileOf = (name: string) => within(screen.getByRole("article", { name }));

async function boot(prepare?: (h: MockHost) => void) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  prepare?.(host);
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(screen.getByRole("button", { name: /^Agents/ }));
  await screen.findByRole("heading", { name: "小队" });
}

describe("agents screen", () => {
  it("creates an agent through the Host", async () => {
    await boot();
    fireEvent.click(screen.getByRole("button", { name: "新建智能体" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^选择 CLI 新建/ }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "选择 Codex" }));
    fireEvent.change(within(dialog).getByLabelText("名字"), { target: { value: "Zoe" } });
    fireEvent.change(within(dialog).getByLabelText("模型"), { target: { value: "gpt-5-codex" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "创建" }));
    await waitFor(async () => {
      const zoe = (await host.agents()).find((a) => a.name === "Zoe");
      expect(zoe?.model).toBe("gpt-5-codex");
      expect(zoe?.provider).toBe("codex");
    });
    await screen.findByText(/gpt-5-codex/);
  });

  it("edits an existing agent from its workstation", async () => {
    await boot();
    fireEvent.click(tileOf("Ada").getByRole("button", { name: "成员操作" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "编辑资料" }));
    await screen.findByRole("heading", { name: "Ada" });
    const model = screen.getByRole("combobox", { name: "模型" });
    fireEvent.change(model, { target: { value: "claude-opus-4.1" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(async () =>
      expect((await host.agents()).find((a) => a.id === "ada")?.model).toBe("claude-opus-4.1"),
    );
  });

  it("names the task a busy agent is parked on and opens its conversation", async () => {
    await boot();
    // Cy is parked on 改密码流程超时 waiting for an answer to its question
    const cy = tileOf("Cy");
    fireEvent.click(cy.getByRole("button", { name: /查看 Cy 的状态：/ }));
    const dialog = await screen.findByRole("complementary", { name: "运行详情" });
    expect(within(dialog).getAllByText("改密码流程超时").length).toBeGreaterThan(0);
  });

  it("lists the agent's conversations, newest first, and opens one of them", async () => {
    await boot();
    // Bob has run three tasks in the seed; the captcha one is still running
    fireEvent.click(tileOf("Bob").getByRole("button", { name: "Bob" }));
    fireEvent.click(await screen.findByRole("tab", { name: "工作" }));
    const history = within(screen.getByRole("region", { name: "运行" }));
    const rows = await history.findAllByRole("button", {
      name: /加图形验证码|侧栏折叠状态持久化|记住窗口/,
    });
    expect(rows).toHaveLength(3);
    expect(rows[0]!.textContent).toContain("加图形验证码");
    fireEvent.click(rows.find((r) => /记住窗口/.test(r.textContent ?? ""))!);
    const dialog = within(await screen.findByRole("complementary", { name: "运行详情" }));
    expect(dialog.getByRole("button", { name: "会话" }).getAttribute("aria-pressed")).toBe("true");
    expect((await dialog.findAllByText("记住窗口位置与大小")).length).toBeGreaterThan(0);
  });

  it("answers the agent's question straight from the workstation", async () => {
    await boot();
    // Cy is parked on its RESET_LINK_TTL question for 改密码流程超时
    fireEvent.click(tileOf("Cy").getByRole("button", { name: /查看 Cy 的状态：/ }));
    const session = within(await screen.findByRole("complementary", { name: "运行详情" }));
    fireEvent.click(await session.findByRole("button", { name: "用代码里的常量" }));
    await waitFor(async () =>
      expect((await host.inbox()).some((i) => i.id === "inbox-pwd-env")).toBe(false),
    );
  });

  it("counts a Run for whoever runs it and shows a parked one as queued", async () => {
    // Cy owns 改密码流程超时, but Ada runs it, and the Run waits for a slot
    await boot((h) => {
      const pwd = h.state.runs.get("run-pwd")!;
      h.state.runs.set(pwd.id, { ...pwd, agentId: "ada", outcome: "running", queued: true });
    });
    expect(tileOf("Ada").getByText("排队中")).toBeTruthy();
    expect(tileOf("Cy").getByText("空闲")).toBeTruthy();
  });

  it("opens a member's page from its card, lists every Run and archives it off the team", async () => {
    await boot();
    fireEvent.click(tileOf("Bob").getByRole("button", { name: "Bob" }));
    await screen.findByRole("heading", { name: "Bob" });
    fireEvent.click(screen.getByRole("tab", { name: "工作" }));
    const runs = within(screen.getByRole("region", { name: "运行" }));
    await waitFor(() =>
      expect(runs.getAllByRole("button", { name: /加图形验证码|侧栏折叠|记住窗口/ })).toHaveLength(
        3,
      ),
    );

    fireEvent.click(screen.getByRole("tab", { name: "设置" }));
    fireEvent.click(screen.getByRole("button", { name: "归档这个智能体" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "确认归档" }),
    );
    await waitFor(async () =>
      expect((await host.agents()).find((a) => a.id === "bob")?.archived).toBe(true),
    );
    await screen.findByRole("heading", { name: "小队" });
    await waitFor(() => expect(screen.queryByRole("article", { name: "Bob" })).toBeNull());
  });

  it("opens a member's detail when the workstation body is clicked", async () => {
    await boot();
    fireEvent.click(screen.getByRole("article", { name: "Bob" }));
    await screen.findByRole("heading", { name: "Bob" });
  });

  it("preselects the member when dispatching a new task from detail", async () => {
    await boot();
    fireEvent.click(tileOf("Bob").getByRole("button", { name: "Bob" }));
    await screen.findByRole("heading", { name: "Bob" });
    fireEvent.click(screen.getByRole("button", { name: "分配工作" }));
    const modal = await screen.findByRole("dialog", { name: "新任务" });
    expect(within(modal).getByRole("button", { name: "Bob" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("saves one field in place and a later field edit keeps it", async () => {
    await boot();
    fireEvent.click(tileOf("Cy").getByRole("button", { name: "Cy" }));
    await screen.findByRole("heading", { name: "Cy" });
    fireEvent.click(screen.getByRole("tab", { name: "能力" }));
    const instructions = screen.getByRole("textbox", { name: "智能体指令" });
    fireEvent.change(instructions, { target: { value: "Only the auth module." } });
    fireEvent.blur(instructions);
    await waitFor(async () =>
      expect((await host.agents()).find((a) => a.id === "cy")?.instructions).toBe(
        "Only the auth module.",
      ),
    );
    fireEvent.click(screen.getByRole("tab", { name: "工作" }));
    fireEvent.click(await screen.findByRole("button", { name: "停止执行" }));
    await waitFor(async () =>
      expect((await host.runs()).find((r) => r.id === "run-pwd")?.outcome).toBe("stopped"),
    );
    // archiving afterwards sends one field, so the saved instructions survive it
    fireEvent.click(screen.getByRole("tab", { name: "设置" }));
    fireEvent.click(screen.getByRole("button", { name: "归档这个智能体" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "确认归档" }),
    );
    await waitFor(async () =>
      expect((await host.agents()).find((a) => a.id === "cy")).toMatchObject({
        archived: true,
        instructions: "Only the auth module.",
      }),
    );
  });

  it("adds up only the tokens a report says it consumed on the agent overview", async () => {
    await boot((h) => {
      const at = new Date().toISOString();
      const pwd = h.state.runs.get("run-pwd")!;
      h.state.runs.set(pwd.id, { ...pwd, startedAt: at });
      h.state.events.set(pwd.id, [
        { kind: "usage", at, inputTokens: 1200, outputTokens: 300, basis: "turn" },
        { kind: "usage", at, inputTokens: 90000, outputTokens: 0, basis: "context" },
      ]);
    });
    fireEvent.click(tileOf("Cy").getByRole("button", { name: "Cy" }));
    await screen.findByRole("heading", { name: "Cy" });
    const recent = within(screen.getByRole("region", { name: "近 30 天" }));
    expect(await recent.findByText(/输入 1200 · 输出 300 · 未汇总报告 1/)).toBeTruthy();
  });

  it("opens the Skills tab and reads the user library through the Host", async () => {
    await boot();
    fireEvent.click(tileOf("Bob").getByRole("button", { name: "Bob" }));
    fireEvent.click(await screen.findByRole("tab", { name: "能力" }));
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "智能体能力" })).getByRole("button", {
        name: "Skills",
      }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "打开 Skill 用户库" }));
    await screen.findByRole("heading", { name: "Skills" });
    fireEvent.click(screen.getAllByRole("button", { name: "添加 Skill" })[0]!);
    await screen.findByRole("dialog", { name: "添加 Skill" });
  });

  it("folds internal supervision wakeups into one history entry", async () => {
    await boot((h) => {
      const source = h.state.runs.get("run-sidebar")!;
      const now = Date.now();
      for (let i = 0; i < 453; i += 1) {
        const at = new Date(now - i * 60_000).toISOString();
        h.state.runs.set(`supervision-${i}`, {
          ...source,
          id: `supervision-${i}`,
          taskId: "",
          agentId: "bob",
          purpose: "supervision",
          startedAt: at,
          endedAt: at,
          lastActivity: at,
          outcome: "done",
          changedFiles: 0,
        });
      }
    });
    fireEvent.click(tileOf("Bob").getByRole("button", { name: "Bob" }));
    await screen.findByRole("heading", { name: "Bob" });
    expect(screen.getByRole("tab", { name: "工作" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "工作" }));

    const supervision = within(await screen.findByRole("region", { name: "监督" }));
    expect(supervision.getByLabelText("持续监督")).toBeTruthy();
    expect(
      (supervision.getByRole("status", { name: "执行记录数" }) as HTMLOutputElement).value,
    ).toBe("453");
    const runs = within(screen.getByRole("region", { name: "运行" }));
    await waitFor(() =>
      expect(runs.getAllByRole("button", { name: /加图形验证码|侧栏折叠|记住窗口/ })).toHaveLength(
        3,
      ),
    );
  });

  it("syncs external instruction updates only when there are no unsaved local edits", async () => {
    await boot();
    fireEvent.click(tileOf("Cy").getByRole("button", { name: "Cy" }));
    await screen.findByRole("heading", { name: "Cy" });
    fireEvent.click(screen.getByRole("tab", { name: "能力" }));
    const instructions = screen.getByRole("textbox", { name: "智能体指令" }) as HTMLTextAreaElement;
    await host.updateAgent("cy", { instructions: "Updated from Host" });
    await waitFor(() => expect(instructions.value).toBe("Updated from Host"));
    fireEvent.change(instructions, { target: { value: "Local unsaved draft" } });
    await host.updateAgent("cy", { instructions: "Concurrent Host update" });
    expect(instructions.value).toBe("Local unsaved draft");
  });
});
