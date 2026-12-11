import { MockHost } from "@align/mock";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Workbench } from "./index.js";
import { setCoordinatorPaneOpen } from "./lib/conversation-panes.js";

let host: MockHost;
beforeEach(() => setCoordinatorPaneOpen(false));
afterEach(() => {
  cleanup();
  host?.dispose();
  vi.restoreAllMocks();
});

async function boot() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  return within(await screen.findByRole("complementary", { name: "项目导航" }));
}

describe("where the person talks to the project's agents", () => {
  it("the project page offers a floating composer for the coordinator", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "Align" }));
    const entry = within(await screen.findByRole("region", { name: "对话入口" }));
    expect(entry.getByPlaceholderText(/说点什么/)).toBeTruthy();
    // The floating bar is only the input: no prompt row above it.
    expect(entry.queryByRole("group", { name: "快捷操作" })).toBeNull();
  });

  it("sending from the project page opens the coordinator pane with the message", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "Align" }));
    const say = vi.spyOn(host, "say");
    const box = await screen.findByPlaceholderText(/说点什么/);
    fireEvent.change(box, { target: { value: "今天先做登录" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    const pane = within(await screen.findByRole("complementary", { name: "总负责对话" }));
    await pane.findByText("今天先做登录");
    expect(say).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("region", { name: "对话入口" })).toBeNull();

    fireEvent.click(pane.getByRole("button", { name: "关闭对话" }));
    // The pane slides closed.
    await waitFor(() =>
      expect(screen.queryByRole("complementary", { name: "总负责对话" })).toBeNull(),
    );
    expect(await screen.findByRole("region", { name: "对话入口" })).toBeTruthy();
  });

  it("the channel page sends into the channel conversation", async () => {
    const sidebar = await boot();
    fireEvent.click(sidebar.getByRole("button", { name: "# 桌面外壳" }));
    const send = vi.spyOn(host, "sendConversation");
    const box = await screen.findByPlaceholderText(/说点什么/);
    fireEvent.change(box, { target: { value: "侧栏折叠做到哪了" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));

    const pane = within(await screen.findByRole("complementary", { name: "频道对话" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send.mock.calls[0]![0].text).toBe("侧栏折叠做到哪了");
    await pane.findByText("侧栏折叠做到哪了");
  });

  it("the sidebar + starts a channel by talking, with the draft ready", async () => {
    const sidebar = await boot();
    const say = vi.spyOn(host, "say");
    fireEvent.click(sidebar.getAllByRole("button", { name: "新建" })[0]!);
    fireEvent.click(await screen.findByRole("menuitem", { name: /^通过对话新建频道/ }));

    const pane = within(await screen.findByRole("complementary", { name: "总负责对话" }));
    const box = (await pane.findByRole("textbox")) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("新建一个频道："));
    await waitFor(() => expect(document.activeElement).toBe(box));
    expect(box.selectionStart).toBe(box.value.length);
    expect(say).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
