import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Workbench } from "./index.js";

/*
 * The 7 main-path acceptance tests for Align's unified workbench against
 * `MockHost({ tickMs: 0 })`: flat `# 频道` navigation without a TabBar,
 * channel work tree + inline creation + context split + pinned bar + policy
 * drawer, centered WorkDetail + separate run/review/session surfaces,
 * Project Global Cockpit, Personal Apps sandbox, Coordinator conversation +
 * undo, and keyboard/collapse shell controls.
 */

let host: MockHost;
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

async function boot(opts: { seeded?: boolean } = {}) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: opts.seeded ?? true });
  const view = render(<Workbench host={host} />);
  if (opts.seeded ?? true) await screen.findByRole("complementary", { name: "项目导航" });
  return view;
}

const sidebar = () => within(screen.getByRole("complementary", { name: "项目导航" }));
const drawer = async (name = "任务详情") =>
  within(await screen.findByRole("complementary", { name }));

describe("Workbench on the mock Host", () => {
  it("lands cleanly on the first #channel with zero TabBar and lets you switch channels", async () => {
    await boot();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(await screen.findByRole("heading", { name: "登录与账户" })).toBeTruthy();
    expect(await screen.findByText("加短信验证码")).toBeTruthy();

    fireEvent.click(sidebar().getByRole("button", { name: "# 桌面外壳" }));
    expect(await screen.findByRole("heading", { name: "桌面外壳" })).toBeTruthy();
    expect(await screen.findByText("侧栏折叠状态持久化")).toBeTruthy();
  });

  it("opens a task in WorkDetail with its live conversation and lets you answer the agent", async () => {
    await boot();
    fireEvent.click(await screen.findByText("改密码流程超时"));
    fireEvent.click((await drawer()).getByRole("button", { name: "查看运行" }));
    const panel = await drawer("运行详情");
    await panel.findAllByText("过期测试的 RESET_LINK_TTL 从哪里读？");
    fireEvent.click(panel.getByRole("button", { name: "用代码里的常量" }));
    await waitFor(async () =>
      expect((await host.inbox()).some((i) => i.id === "inbox-pwd-env")).toBe(false),
    );
    await panel.findAllByText("你的回答：用代码里的常量");
  });

  it("creates a task inline in the #channel work tree and dispatches it to an Agent", async () => {
    await boot();
    const input = await screen.findByPlaceholderText(/在 #登录与账户 添加新任务/);
    fireEvent.change(input, { target: { value: "登录页增加记住我" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(async () =>
      expect((await host.tasks()).some((t) => t.title === "登录页增加记住我")).toBe(true),
    );
    const created = (await host.tasks()).find((t) => t.title === "登录页增加记住我")!;
    expect(created.areaId).toBe("auth");

    const panel = await drawer();
    fireEvent.click(panel.getByRole("button", { name: /派给/ }));
    await waitFor(async () =>
      expect((await host.runs()).some((r) => r.taskId === created.id)).toBe(true),
    );
    await host.settle();
    await (await drawer("运行详情")).findAllByText(/开始处理「登录页增加记住我」/);
  });

  it("switches #channel context split view, pins a web link, and persists channel execution policy", async () => {
    await boot();
    fireEvent.click(screen.getByRole("button", { name: /^上下文/ }));
    expect(await screen.findByRole("complementary", { name: "上下文目录" })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "captcha.md" })).toBeTruthy();

    fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "设置" }));
    const toggle = (await screen.findByRole("checkbox", {
      name: "独立 Git Worktree 隔离",
    })) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    await waitFor(async () => {
      const auth = (await host.areas()).find((a) => a.id === "auth");
      expect(auth?.policy?.worktreeIsolation).toBe(false);
    });
  });

  it("opens Project Global Cockpit and Personal Apps sandbox from the flat sidebar", async () => {
    await boot();
    fireEvent.click(sidebar().getByRole("button", { name: "Align" }));
    expect(await screen.findByRole("navigation", { name: "项目全局导航" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "项目总览" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "节点图谱" })).toBeNull();
    expect(screen.getByRole("button", { name: /^PR 与分支/ })).toBeTruthy();

    fireEvent.click(sidebar().getByRole("button", { name: "登录与验证码调测沙盒" }));
    expect(await screen.findByRole("heading", { name: "登录与验证码调测沙盒" })).toBeTruthy();
  });

  it("writes a task from Ada's coordinator conversation and undoes it again", async () => {
    await boot();
    const before = (await host.tasks()).length;
    fireEvent.click(sidebar().getByRole("button", { name: "总负责" }));
    const box = await screen.findByPlaceholderText(/描述一个目标/);
    fireEvent.change(box, { target: { value: "支持企业微信登录" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(async () => {
      await host.settle();
      expect((await host.tasks()).length).toBe(before + 1);
    });
    const written = (await host.tasks()).at(-1)!;
    await screen.findByText(new RegExp(`创建了任务 ${written.id}`), {}, { timeout: 5000 });
    fireEvent.click(await screen.findByRole("button", { name: "撤销" }, { timeout: 5000 }));
    await waitFor(async () => expect((await host.tasks()).length).toBe(before), {
      timeout: 5000,
    });
  }, 20_000);

  it("supports sidebar collapse, global navigation entries, and first-run empty project entry", async () => {
    MotionGlobalConfig.skipAnimations = true;
    try {
      await boot();
      fireEvent.click(sidebar().getByRole("button", { name: /^记忆/ }));
      expect(await screen.findByRole("heading", { name: "全局记忆" })).toBeTruthy();

      fireEvent.click(sidebar().getByRole("button", { name: "收起侧栏" }));
      // The sidebar slides away over a short exit.
      await waitFor(() =>
        expect(screen.queryByRole("complementary", { name: "项目导航" })).toBeNull(),
      );
      fireEvent.click(await screen.findByRole("button", { name: /展开侧栏/ }));
      expect(await screen.findByRole("complementary", { name: "项目导航" })).toBeTruthy();

      host.dispose();
      await boot({ seeded: false });
      expect(await screen.findByRole("button", { name: "打开仓库…" })).toBeTruthy();
    } finally {
      MotionGlobalConfig.skipAnimations = false;
    }
  });
});
