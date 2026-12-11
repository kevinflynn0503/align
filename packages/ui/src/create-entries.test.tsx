import { MockHost } from "@align/mock";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Workbench } from "./index.js";
import { setCoordinatorPaneOpen } from "./lib/conversation-panes.js";

/*
 * Every "new" offers what it can make before it makes anything (flow-audit
 * 7.14): the kinds in a menu, the usual one marked as the default, and
 * "by talking" wherever the coordinator can do the work.
 */

let host: MockHost;
beforeEach(() => {
  localStorage.clear();
  setCoordinatorPaneOpen(false);
});
afterEach(() => {
  cleanup();
  host?.dispose();
});

async function boot() {
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  return within(await screen.findByRole("complementary", { name: "项目导航" }));
}

describe("create entries", () => {
  it("the sidebar's project + lists channel-by-talking (default) and task, and a task opens the new-task dialog", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getAllByRole("button", { name: "新建" })[0]!);
    const [byTalking, task] = await screen.findAllByRole("menuitem");
    expect(byTalking!.textContent).toBe("通过对话新建频道默认");
    expect(task!.textContent).toBe("新建任务");
    fireEvent.click(task!);
    expect(await screen.findByRole("dialog", { name: "新任务" })).toBeTruthy();
  });

  it("a channel's new menu offers task (default), submodule and by talking", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "# 桌面外壳" }));
    const main = await screen.findByRole("main");
    fireEvent.click(within(main).getByRole("button", { name: "新建" }));
    const [task, module, talking] = await screen.findAllByRole("menuitem");
    expect(task!.textContent).toBe("任务默认");
    expect(talking!.textContent).toBe("通过对话新建");
    fireEvent.click(module!);
    expect(await screen.findByPlaceholderText(/输入子模块名称/)).toBeTruthy();
  });

  it("the squad's new-agent menu offers a fresh agent and a copy of each member", async () => {
    await boot();
    fireEvent.click(screen.getByRole("button", { name: /^Agents/ }));
    await screen.findByRole("heading", { name: "小队" });
    fireEvent.click(screen.getByRole("button", { name: "新建智能体" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items[0]!.textContent).toBe("选择 CLI 新建默认");
    const copy = items.find((item) => item.textContent?.startsWith("复制 Ada"));
    expect(copy).toBeTruthy();
    fireEvent.click(copy!);
    expect(await screen.findByRole("dialog", { name: "复制智能体" })).toBeTruthy();
  });
});
