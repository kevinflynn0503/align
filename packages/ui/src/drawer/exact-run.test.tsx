import type { QuestionItem, TimelineEvent } from "@align/contracts";
import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { StoreProvider, useStore } from "../store.js";
import { useEffect, useRef } from "react";
import { RunDetail } from "./run-detail.js";

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 900, 600));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
});

let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
  vi.restoreAllMocks();
});
function append(runId: string, event: TimelineEvent) {
  host.state.events.set(runId, [...(host.state.events.get(runId) ?? []), event]);
  host.bus.emitEvent(runId, event);
}

it("keeps the selected older live execution interactive while a newer foreign execution stays untouched", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  const own = host.state.runs.get("run-pwd")!,
    now = new Date().toISOString();
  host.state.runs.set("foreign-newer", {
    ...own,
    id: "foreign-newer",
    agentId: "ada",
    outcome: "done",
    startedAt: now,
    endedAt: now,
  });
  host.state.events.set("foreign-newer", [
    { kind: "message", at: now, role: "agent", text: "Foreign response" },
  ]);
  const stream = vi.spyOn(host, "runStream");
  const answers = vi.spyOn(host, "resolveInbox").mockImplementation(async (id, answer) => {
    const item = host.state.inbox.get(id)!;
    host.state.inbox.delete(id);
    append(item.runId!, {
      kind: "inbox_resolved",
      at: new Date().toISOString(),
      itemId: id,
      answer,
    });
    host.bus.emit("inbox");
  });
  const say = vi
    .spyOn(host, "say")
    .mockRejectedValueOnce(new Error("send unavailable"))
    .mockImplementation(async (target, text) => {
      if (!("runId" in target)) throw new Error("exact execution required");
      append(target.runId, { kind: "message", at: new Date().toISOString(), role: "human", text });
      return host.state.runs.get(target.runId)!;
    });
  const stop = vi.spyOn(host, "stopRun").mockImplementation(async (id) => {
    const current = host.state.runs.get(id)!;
    host.state.runs.set(id, { ...current, outcome: "stopped", endedAt: new Date().toISOString() });
  });
  const view = render(
    <MantineProvider>
      <StoreProvider host={host}>
        <RunDetail id={own.taskId} pane="chat" runId={own.id} />
      </StoreProvider>
    </MantineProvider>,
  );
  await screen.findByRole("button", { name: "用代码里的常量" });
  expect(stream.mock.calls.some(([id]) => id === own.id)).toBe(true);
  expect(stream.mock.calls.some(([id]) => id === "foreign-newer")).toBe(false);
  await act(async () =>
    append(own.id, {
      kind: "message",
      at: new Date().toISOString(),
      role: "agent",
      text: "Live event after opening",
    }),
  );
  await screen.findByText("Live event after opening");
  expect(screen.queryByText("Foreign response")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "用代码里的常量" }));
  await waitFor(() => expect(answers).toHaveBeenCalledWith("inbox-pwd-env", "用代码里的常量"));
  const question: QuestionItem = {
    id: "exact-question",
    kind: "question",
    agentId: own.agentId,
    runId: own.id,
    taskId: own.taskId,
    createdAt: now,
    title: "Pick a direction",
    body: "Choose the next check",
    options: ["Check receipts", "Check layout"],
  };
  await act(async () => {
    host.state.inbox.set(question.id, question);
    append(own.id, { kind: "inbox", at: new Date().toISOString(), item: question });
    host.bus.emit("inbox");
  });
  fireEvent.click(await screen.findByRole("button", { name: "Check receipts" }));
  await waitFor(() => expect(answers).toHaveBeenCalledWith(question.id, "Check receipts"));
  fireEvent.click(screen.getByRole("button", { name: /^Cy/ }));
  fireEvent.change(await screen.findByRole("textbox", { name: "这一轮用的模型" }), {
    target: { value: "selected/model" },
  });
  fireEvent.click(await screen.findByRole("button", { name: "只用于这一轮" }));
  fireEvent.keyDown(await screen.findByRole("textbox", { name: "这一轮用的模型" }), {
    key: "Escape",
  });
  const input = screen.getByRole("textbox", { name: "执行消息" });
  fireEvent.change(input, { target: { value: "Continue this exact run" } });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await screen.findByRole("alert");
  expect(input).toHaveProperty("value", "Continue this exact run");
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() => expect(input).toHaveProperty("value", ""));
  expect(say.mock.calls.map(([target]) => target)).toEqual([{ runId: own.id }, { runId: own.id }]);
  expect(say.mock.calls[1]?.[2]).toEqual({ model: "selected/model" });
  fireEvent.click(screen.getByRole("button", { name: "停止执行" }));
  await waitFor(() => expect(screen.queryByRole("textbox", { name: "执行消息" })).toBeNull());
  expect(stop).toHaveBeenCalledExactlyOnceWith(own.id);
  expect(host.state.runs.get("foreign-newer")?.outcome).toBe("done");
  view.unmount();
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <RunDetail id={own.taskId} pane="chat" runId="foreign-newer" />
      </StoreProvider>
    </MantineProvider>,
  );
  await screen.findByText("Foreign response");
  expect(screen.queryByRole("textbox", { name: "执行消息" })).toBeNull();
  expect(screen.queryByRole("button", { name: "用代码里的常量" })).toBeNull();
});

it("resets the draft when selecting another execution and never reopens a closed drawer for a late receipt", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  await host.settle();
  const own = host.state.runs.get("run-pwd")!,
    task = (await host.tasks()).find((item) => item.id !== own.taskId)!;
  const other = {
    ...own,
    id: "other-live",
    taskId: task.id,
    agentId: "bob",
    startedAt: new Date().toISOString(),
  };
  host.state.runs.set(other.id, other);
  let release!: () => void, readBack!: () => void;
  const held = new Promise<void>((resolve) => {
      release = resolve;
    }),
    confirmed = new Promise<void>((resolve) => {
      readBack = resolve;
    });
  const say = vi.spyOn(host, "say").mockImplementation(async () => {
    await held;
    const current = host.state.runs.get(own.id)!;
    host.state.runs.set(own.id, { ...current, outcome: "done", endedAt: new Date().toISOString() });
    const next = {
      ...current,
      id: "acknowledged-next",
      outcome: "running" as const,
      startedAt: new Date().toISOString(),
    };
    host.state.runs.set(next.id, next);
    return next;
  });
  const read = host.agentActivitySnapshot.bind(host);
  vi.spyOn(host, "agentActivitySnapshot").mockImplementation(async (...args) => {
    const result = await read(...args);
    if (
      result.agents.some((agent) =>
        agent.groups.some((group) => group.liveRuns.some((run) => run.id === "acknowledged-next")),
      )
    )
      readBack();
    return result;
  });
  function Drawer() {
    const s = useStore(),
      opened = useRef(false);
    useEffect(() => {
      if (s.ready && !opened.current) {
        opened.current = true;
        s.open({ kind: "task", id: own.taskId, tab: "chat", runId: own.id });
      }
    }, [s.ready, s.open]);
    return (
      <>
        <button
          onClick={() => s.open({ kind: "task", id: other.taskId, tab: "chat", runId: other.id })}
        >
          Other execution
        </button>
        <button
          onClick={() => s.open({ kind: "task", id: own.taskId, tab: "chat", runId: own.id })}
        >
          Original execution
        </button>
        <output aria-label="Panel">{s.panel.kind}</output>
        {s.panel.kind === "task" && (
          <RunDetail
            id={s.panel.id}
            pane="chat"
            {...(s.panel.runId ? { runId: s.panel.runId } : {})}
          />
        )}
      </>
    );
  }
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <Drawer />
      </StoreProvider>
    </MantineProvider>,
  );
  fireEvent.change(await screen.findByRole("textbox", { name: "执行消息" }), {
    target: { value: "Private draft for the first run" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Other execution" }));
  expect(await screen.findByRole("textbox", { name: "执行消息" })).toHaveProperty("value", "");
  fireEvent.click(screen.getByRole("button", { name: "Original execution" }));
  const input = await screen.findByRole("textbox", { name: "执行消息" });
  fireEvent.change(input, { target: { value: "A delayed follow-up" } });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() => expect(say).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "关闭 · Esc" }));
  await act(async () => {
    release();
    await confirmed;
  });
  expect(screen.getByRole("status", { name: "Panel" }).textContent).toBe("none");
  expect(screen.queryByRole("textbox", { name: "执行消息" })).toBeNull();
});
