import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { Workbench } from "./index.js";

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

async function boot(seeded = true) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded });
  render(<Workbench host={host} />);
  if (!seeded) return null;
  return within(await screen.findByRole("complementary", { name: "项目导航" }));
}

const menuItem = async (name: string) => within(await screen.findByRole("menu")).getByText(name);

describe("leaving the guide", () => {
  it("lets the person leave a guide that belongs to an open project, and only then", async () => {
    await boot(false);
    await screen.findByRole("button", { name: "打开仓库…" });
    expect(screen.queryByRole("button", { name: "退出引导" })).toBeNull();

    host.dispose();
    const sidebar = (await boot())!;
    fireEvent.click(sidebar.getByRole("button", { name: "Align 的选项" }));
    fireEvent.click(await menuItem("重新体验首次上手"));
    fireEvent.click(await screen.findByRole("button", { name: "退出引导" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: "退出引导" })).toBeNull());
    expect(screen.queryByRole("region", { name: "总负责" })).toBeNull();
    expect(screen.getByRole("complementary", { name: "项目导航" })).toBeTruthy();
  });
});

describe("projects in the sidebar", () => {
  it("removes a project from the list without touching it, and closes it when it is the open one", async () => {
    const sidebar = (await boot())!;
    const earlier = (await host.recentProjects())[1]!;

    fireEvent.click(sidebar.getByRole("button", { name: `${earlier.name} 的选项` }));
    fireEvent.click(await menuItem("从列表移除"));
    expect(await screen.findByText(/仓库里的文件不会被改动/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "移除" }));
    await waitFor(async () =>
      expect((await host.recentProjects()).some((r) => r.repoRoot === earlier.repoRoot)).toBe(
        false,
      ),
    );
    await waitFor(() => expect(sidebar.queryByRole("button", { name: earlier.name })).toBeNull());
    expect((await host.project())?.repoRoot).not.toBe(earlier.repoRoot);

    fireEvent.click(sidebar.getByRole("button", { name: "Align 的选项" }));
    fireEvent.click(await menuItem("从列表移除"));
    expect(await screen.findByText(/移除后会关闭这个项目/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "移除" }));
    expect(await screen.findByRole("button", { name: "打开仓库…" })).toBeTruthy();
    expect(await host.project()).toBeNull();
  });
});

describe("deleting a channel", () => {
  it("says what goes with it, then removes the channel, its tasks and sub-channels", async () => {
    const sidebar = (await boot())!;
    const channel = [...(await host.areas())].find((a) => a.title === "桌面外壳")!;
    const inside = (await host.areas()).filter(
      (a) => a.id === channel.id || a.parentId === channel.id,
    );
    const doomed = (await host.tasks()).filter((t) => inside.some((a) => a.id === t.areaId));
    expect(doomed.length).toBeGreaterThan(0);
    const survivors = (await host.tasks()).length - doomed.length;

    fireEvent.click(sidebar.getByRole("button", { name: "# 桌面外壳" }));
    await screen.findByRole("heading", { name: "桌面外壳" });
    fireEvent.click(sidebar.getByRole("button", { name: "桌面外壳 的选项" }));
    fireEvent.click(await menuItem("删除频道"));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(new RegExp(`${doomed.length} 个任务`))).toBeTruthy();
    expect(dialog.getByText("此操作无法撤销。")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "删除" }));

    await waitFor(async () =>
      expect((await host.areas()).some((a) => a.id === channel.id)).toBe(false),
    );
    expect((await host.tasks()).length).toBe(survivors);
    await waitFor(() => expect(sidebar.queryByRole("button", { name: "# 桌面外壳" })).toBeNull());
    // the open channel is gone, so the window is back on the project overview
    expect(screen.queryByRole("heading", { name: "桌面外壳" })).toBeNull();
  });
});

describe("a new app", () => {
  it("starts as a sentence in the coordinator chat, ready to finish", async () => {
    const sidebar = (await boot())!;
    fireEvent.click(sidebar.getByRole("button", { name: "新建应用" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /^通过对话新建应用/ }));
    const box = (await screen.findByPlaceholderText(/描述一个目标/)) as HTMLTextAreaElement;
    expect(box.value).toBe("我想新建一个应用：");
    await waitFor(() => expect(document.activeElement).toBe(box));
  });
});
