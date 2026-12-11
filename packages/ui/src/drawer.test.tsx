import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Workbench } from "./index.js";

/*
 * The right drawer and the composer inside it (32 §12.1, §12.4): what a person
 * can still do while a task is open, and where a turn's model now lives.
 */

let host: MockHost;
afterEach(() => host?.dispose());

async function boot() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  await screen.findAllByText("加短信验证码");
}

/** Open the seeded to-do task and return its drawer. */
async function openTodo() {
  fireEvent.click((await screen.findAllByText("加短信验证码"))[0]!);
  return within(await screen.findByRole("complementary", { name: "任务详情" }));
}

describe("the task drawer", () => {
  it("opens centred over the board and closes on Esc or a click outside", async () => {
    await boot();
    const panel = await openTodo();
    await panel.findByText("支持国内号码；60 秒限流；测试覆盖限流。");
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("complementary", { name: "任务详情" })).toBeNull(),
    );
    await openTodo();
    fireEvent.mouseDown(screen.getByRole("complementary", { name: "任务详情" }).parentElement!);
    await waitFor(() =>
      expect(screen.queryByRole("complementary", { name: "任务详情" })).toBeNull(),
    );
  });

  it("dispatches the open task with the ⌘⏎ chord from the composer", async () => {
    await boot();
    fireEvent.click((await openTodo()).getByRole("button", { name: "打开会话" }));
    const panel = within(await screen.findByRole("complementary", { name: "运行详情" }));
    fireEvent.keyDown(panel.getByPlaceholderText(/说点什么/), { key: "Enter", metaKey: true });
    await waitFor(async () =>
      expect((await host.runs()).some((r) => r.taskId === "t-captcha-sms")).toBe(true),
    );
  });

  it("goes from a merge conflict on the task to the change itself", async () => {
    await boot();
    host.conflict("run-sidebar", ["apps/desktop/src/main/window-state.ts"]);
    fireEvent.click(await screen.findByRole("button", { name: "# 桌面外壳" }));
    fireEvent.click((await screen.findAllByText("侧栏折叠状态持久化"))[0]!);
    const panel = within(await screen.findByRole("complementary", { name: "任务详情" }));
    fireEvent.click(await panel.findByRole("button", { name: /查看改动/ }));
    const run = within(await screen.findByRole("complementary", { name: "运行详情" }));
    await run.findByText(/sidebarCollapsed: boolean;/);
    fireEvent.click(run.getByRole("button", { name: "返回工作详情" }));
    await screen.findByRole("complementary", { name: "任务详情" });
  });

  it("keeps model and effort inside the composer's one agent chip", async () => {
    await boot();
    fireEvent.click((await openTodo()).getByRole("button", { name: "打开会话" }));
    const panel = within(await screen.findByRole("complementary", { name: "运行详情" }));
    // the task inherits Ada from the auth node; she is the only chip in the row
    const chip = panel.getByRole("button", { name: /^Ada/ });
    expect(panel.queryByText("claude-sonnet-4.5")).toBeNull();

    fireEvent.click(chip);
    const model = await screen.findByRole("textbox", { name: "这一轮用的模型" });
    expect((model as HTMLInputElement).value).toBe("claude-sonnet-4.5");
    fireEvent.change(model, { target: { value: "claude-opus-4.1" } });
    fireEvent.keyDown(model, { key: "Enter" });
    // the override is marked on the chip and stays off the Agent
    await within(chip).findByRole("img", { name: "这一轮有改动" });
    expect((await host.agents()).find((a) => a.id === "ada")?.model).toBe("claude-sonnet-4.5");
  });
});

describe("the node drawer", () => {
  it("reads inherited ownership and keeps technical identifiers outside the work detail", async () => {
    await boot();
    const panel = await openTodo();
    fireEvent.click(
      within(panel.getByRole("navigation", { name: "所属" })).getByRole("button", {
        name: "验证码",
      }),
    );
    const node = within(await screen.findByRole("complementary", { name: "节点详情" }));
    await node.findAllByRole("heading", { name: "验证码" });
    const properties = within(node.getByRole("complementary", { name: "属性" }));
    // the node has no owner of its own; the property row says where Ada comes from
    expect(properties.getByRole("button", { name: /Ada 负责 · 继承自上级/ })).toBeTruthy();
    expect(properties.getByText(/登录与账户/)).toBeTruthy();
    expect(node.queryByText("captcha")).toBeNull();
    expect(properties.queryByText("packages/auth/src/captcha/**")).toBeNull();
  });
});
