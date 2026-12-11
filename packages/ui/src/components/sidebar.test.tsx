import { MockHost } from "@align/mock";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Workbench } from "../index.js";

let host: MockHost;
afterEach(() => host?.dispose());

async function boot(configure?: (host: MockHost) => void) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  configure?.(host);
  render(<Workbench host={host} />);
  return within(await screen.findByRole("complementary", { name: "项目导航" }));
}

describe("Sidebar", () => {
  it("renders flat #channels, personal apps, and bottom-pinned global bar without legacy tab bar or record rows", async () => {
    const sidebar = await boot();
    expect(sidebar.getByRole("button", { name: "总负责" })).toBeTruthy();
    expect(sidebar.getByRole("button", { name: "Align" })).toBeTruthy();
    expect(sidebar.getByRole("button", { name: "# 登录与账户" })).toBeTruthy();
    expect(sidebar.getByRole("button", { name: "# 桌面外壳" })).toBeTruthy();
    expect(sidebar.getByRole("button", { name: "# 性能" })).toBeTruthy();
    expect(sidebar.getByRole("button", { name: "登录与验证码调测沙盒" })).toBeTruthy();
    expect(sidebar.getByRole("button", { name: "跨项目发版排期台" })).toBeTruthy();

    for (const label of ["笔记", /^记忆/, "Skills", /^Agents/, "设置"]) {
      expect(sidebar.getByRole("button", { name: label })).toBeTruthy();
    }

    // The component library only exists once a component is registered.
    expect(sidebar.queryByRole("button", { name: "UI 组件库" })).toBeNull();

    // Zero top TabBar and zero legacy 工作/需求/缺陷/反馈/新任务 clutter in the sidebar.
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(sidebar.queryByRole("button", { name: /^工作/ })).toBeNull();
    expect(sidebar.queryByRole("button", { name: /^需求/ })).toBeNull();
    expect(sidebar.queryByRole("button", { name: /^缺陷/ })).toBeNull();
    expect(sidebar.queryByRole("button", { name: /^反馈/ })).toBeNull();
    expect(sidebar.queryByRole("button", { name: "新任务" })).toBeNull();
  });

  it("shows the component library once a component is registered", async () => {
    const shown = await boot((h) => {
      h.contextResources = async () => [
        {
          id: "button",
          title: "Button",
          path: "src/button.tsx",
          kind: "component",
          ownerId: null,
          state: "reference",
        },
      ];
    });
    expect(await shown.findByRole("button", { name: "UI 组件库" })).toBeTruthy();
    expect(shown.getByRole("button", { name: "笔记" })).toBeTruthy();
    expect(shown.getByRole("button", { name: /^记忆/ })).toBeTruthy();
  });

  it("opens a #channel's context directory and keeps configuration files out", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "# 登录与账户" }));
    await screen.findByRole("heading", { name: "登录与账户" });
    fireEvent.click(screen.getByRole("button", { name: /^上下文/ }));
    expect(screen.queryByRole("button", { name: "project.yaml" })).toBeNull();
    expect(await screen.findByRole("button", { name: "captcha.md" })).toBeTruthy();
  });

  it("keeps a module body out of channel context while opening other resources", async () => {
    const path = ".work/modules/auth.md";
    const sidebar = await boot((h) => {
      const resources = h.contextResources;
      h.contextResources = async () => [
        ...(await resources()),
        {
          id: "auth-body",
          title: "登录模块正文",
          path,
          kind: "document",
          ownerId: "auth",
          state: "draft",
        },
      ];
      h.state.files.set(path, "# 登录模块正文\n\n唯一正文。");
    });
    fireEvent.click(sidebar.getByRole("button", { name: "# 登录与账户" }));
    fireEvent.click(await screen.findByRole("button", { name: /^上下文/ }));
    expect(screen.queryByRole("button", { name: "登录模块正文" })).toBeNull();
  });

  it("opens registered workflow context inside a #channel without an Agent and keeps configuration out", async () => {
    const document = ".work/project/design.md";
    const listFiles = vi.fn(async () => []);
    const sidebar = await boot((h) => {
      h.state.project = { ...h.state.project!, dataMode: "workflow", coordinatorId: null };
      h.state.agents.clear();
      h.state.runs.clear();
      h.state.inbox.clear();
      h.listFiles = listFiles;
      h.state.files.set(document, "# A registered design\n\nReady to read.\n");
      h.contextResources = async () => [
        {
          id: "design",
          title: "产品行为设计",
          path: document,
          kind: "document",
          ownerId: "auth",
          state: "draft",
        },
        {
          id: "hidden",
          title: "内部同步说明",
          path: ".work/internal.md",
          kind: "document",
          ownerId: "auth",
          state: "reference",
          navigation: false,
        },
        {
          id: "config",
          title: "项目配置",
          path: ".work/project.yaml",
          kind: "definition",
          ownerId: null,
          state: "draft",
        },
      ];
    });
    fireEvent.click(sidebar.getByRole("button", { name: "# 登录与账户" }));
    fireEvent.click(await screen.findByRole("button", { name: /^上下文/ }));
    fireEvent.click(await screen.findByRole("button", { name: "产品行为设计" }));
    expect((await screen.findByRole("textbox", { name: /design\.md/ })).textContent).toContain(
      "Ready to read.",
    );
    expect(screen.queryByRole("button", { name: "项目配置" })).toBeNull();
    expect(screen.queryByRole("button", { name: "内部同步说明" })).toBeNull();
    expect(await host.runs()).toHaveLength(0);
    expect(listFiles).not.toHaveBeenCalled();
  });

  it("lists the repositories opened before under the current project and switches to one", async () => {
    const sidebar = await boot();
    const earlier = (await host.recentProjects())[1]!;

    fireEvent.click(sidebar.getByRole("button", { name: earlier.name }));
    await waitFor(async () => expect((await host.project())?.repoRoot).toBe(earlier.repoRoot));
  });

  it("asks the desktop shell for a second window on the open repository", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "Align 的选项" }));
    const menu = await screen.findByRole("menu", {}, { timeout: 3000 });
    const open = (await host.project())!.repoRoot;

    fireEvent.click(within(menu).getByText("在新窗口打开"));
    await waitFor(() => expect(host.windowRequests).toEqual([open]));
  });

  it("re-enters the first-run guide without deleting the current project data", async () => {
    const sidebar = await boot();
    await host.settle();
    const beforeAgents = await host.agents();
    const beforeTasks = await host.tasks();
    fireEvent.click(sidebar.getByRole("button", { name: "Align 的选项" }));
    const menu = await screen.findByRole("menu", {}, { timeout: 3000 });

    fireEvent.click(within(menu).getByText("重新体验首次上手"));

    await screen.findByRole("list", { name: "步骤" });
    expect(await host.agents()).toEqual(beforeAgents);
    expect(await host.tasks()).toEqual(beforeTasks);
    // beside the guide the right side is a placeholder, not the working shell
    expect(
      within(screen.getByRole("region", { name: "预览" })).getByRole("heading", {
        name: "先在左侧完成配置",
      }),
    ).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "项目导航" })).toBeNull();
  });

  it("exposes notifications toggle in the compact sidebar header", async () => {
    const sidebar = await boot();
    expect((await host.inbox()).length).toBeGreaterThan(0);
    fireEvent.click(sidebar.getByRole("button", { name: "通知" }));
    await screen.findByRole("complementary", { name: "通知" });
  });
});
