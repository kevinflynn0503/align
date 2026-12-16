import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { Workbench } from "../index.js";
import { ChannelChatPane } from "../screens/channel/channel-chat-pane.js";
import { StoreProvider } from "../store.js";
import { QuickActions } from "./quick-actions.js";

let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
  vi.restoreAllMocks();
});

const openCoordinator = async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  await screen.findAllByText("加短信验证码");
  fireEvent.click(screen.getByRole("button", { name: "总负责" }));
  return await screen.findByPlaceholderText(/描述一个目标/);
};

it("coordinator: a send button puts its text in the conversation and starts a run", async () => {
  const input = await openCoordinator();
  const say = vi.spyOn(host, "say");
  const row = within(await screen.findByRole("group", { name: "快捷操作" }));
  expect(row.getAllByRole("button")).toHaveLength(5);

  fireEvent.click(row.getByRole("button", { name: "汇报当前进展" }));

  await waitFor(() => expect(say).toHaveBeenCalledTimes(1));
  expect(say.mock.calls[0]![1]).toContain("汇报一下当前进展");
  expect((await screen.findAllByText(/汇报一下当前进展/)).length).toBeGreaterThan(0);
  expect((input as HTMLTextAreaElement).value).toBe("");
});

it("coordinator: a fill button leaves its opening in the focused input", async () => {
  const input = (await openCoordinator()) as HTMLTextAreaElement;
  const say = vi.spyOn(host, "say");

  fireEvent.click(screen.getByRole("button", { name: "新建一个应用：" }));

  await waitFor(() => expect(input.value).toBe("新建一个应用："));
  expect(document.activeElement).toBe(input);
  expect(input.selectionStart).toBe(input.value.length);
  expect(say).not.toHaveBeenCalled();
});

const channel = async (channelId: string, idle = false) => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  // Replace records in this Host only: seeded task objects can be shared by later Hosts.
  if (idle) {
    for (const [id, task] of host.state.tasks)
      host.state.tasks.set(id, { ...task, status: "review" });
  }
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <ChannelChatPane
          channelId={channelId}
          channelTitle={channelId}
          defaultAgent={undefined}
          onClose={() => {}}
        />
      </StoreProvider>
    </MantineProvider>,
  );
  return await screen.findByRole("group", { name: "快捷操作" });
};

it("channel: dispatch and stuck-task buttons appear only when the channel has such tasks", async () => {
  const withWork = within(await channel("auth"));
  expect(await withWork.findByRole("button", { name: "派发待办" })).toBeTruthy();
  expect(withWork.getByRole("button", { name: "拆分这个频道的任务" })).toBeTruthy();
  expect(withWork.getByRole("button", { name: "看看卡住的任务" })).toBeTruthy();
  cleanup();
  host.dispose();

  const idle = within(await channel("shell", true));
  expect(await idle.findByRole("button", { name: "拆分这个频道的任务" })).toBeTruthy();
  await waitFor(() =>
    expect(
      (screen.getByRole("textbox", { name: "频道对话输入" }) as HTMLTextAreaElement).disabled,
    ).toBe(false),
  );
  expect(idle.queryByRole("button", { name: "派发待办" })).toBeNull();
  expect(idle.queryByRole("button", { name: "看看卡住的任务" })).toBeNull();
});

it("channel: a send button sends into the channel conversation", async () => {
  const row = within(await channel("auth"));
  const send = vi.spyOn(host, "sendConversation");
  // The channel can rebind while the project and its agents load. Wait for
  // its actual tasks and use the current action, not a detached initial chip.
  await row.findByRole("button", { name: "派发待办" });
  const split = await waitFor(() => {
    const action = row.getByRole("button", { name: "拆分这个频道的任务" }) as HTMLButtonElement;
    expect(action.disabled).toBe(false);
    return action;
  });
  fireEvent.click(split);

  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0]![0].text).toContain("拆成可验证的任务");
});

it("task: one button fills the opening, another sends its prompt", async () => {
  const onFill = vi.fn();
  const onSend = vi.fn();
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <QuickActions
          scenario="task"
          busy={false}
          replying={false}
          onSend={onSend}
          onFill={onFill}
        />
      </StoreProvider>
    </MantineProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "交给…" }));
  fireEvent.click(screen.getByRole("button", { name: "拆成子任务" }));
  expect(onFill).toHaveBeenCalledWith("把这个任务交给：");
  expect(onSend).toHaveBeenCalledWith("把这个任务拆成更小的可验证子任务。");
});

it("shows buttons but does not act while the agent is replying, except when steering a build", async () => {
  const onSend = vi.fn();
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  const row = (scenario: "coordinator" | "guide-building") => (
    <MantineProvider>
      <StoreProvider host={host}>
        <QuickActions scenario={scenario} busy={false} replying onSend={onSend} onFill={vi.fn()} />
      </StoreProvider>
    </MantineProvider>
  );
  const view = render(row("coordinator"));
  const report = await screen.findByRole("button", { name: "汇报当前进展" });
  expect((report as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(report);
  expect(onSend).not.toHaveBeenCalled();

  view.rerender(row("guide-building"));
  fireEvent.click(await screen.findByRole("button", { name: "合并成更少的频道" }));
  expect(onSend).toHaveBeenCalledWith("请把频道合并成更少的几个。");
});

it("the guide's reading stage offers its three buttons: two send, one fills", async () => {
  const onSend = vi.fn();
  const onFill = vi.fn();
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <QuickActions
          scenario="guide-materials"
          busy={false}
          replying={false}
          onSend={onSend}
          onFill={onFill}
        />
      </StoreProvider>
    </MantineProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "我想先说要做什么" }));
  fireEvent.click(screen.getByRole("button", { name: "只先做一件事" }));
  expect(screen.getAllByRole("button")).toHaveLength(3);
  expect(onSend).toHaveBeenCalledTimes(1);
  expect(onFill).toHaveBeenCalledWith("我想做的是：");
});
