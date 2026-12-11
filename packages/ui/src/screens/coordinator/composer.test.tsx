import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { formatToolName, summarize } from "../../host/vm-tools.js";
import { Workbench } from "../../index.js";

let host: MockHost;

afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

it("keeps a rejected coordinator draft and does not submit it twice", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  const say = vi.spyOn(host, "say").mockRejectedValue(new Error("offline"));
  render(<Workbench host={host} />);

  await screen.findAllByText("加短信验证码");
  fireEvent.click(screen.getByRole("button", { name: "总负责" }));
  const input = await screen.findByPlaceholderText(/描述一个目标/);
  fireEvent.change(input, { target: { value: "保留这句以便重试" } });
  const send = screen.getByRole("button", { name: "发送" });
  fireEvent.click(send);
  fireEvent.click(send);

  await waitFor(() => expect(say).toHaveBeenCalledTimes(1));
  await waitFor(() => expect((input as HTMLTextAreaElement).value).toBe("保留这句以便重试"));
  expect(await screen.findByText("发送失败，请检查 CLI 连接后重试。")).toBeTruthy();
});

it("picks model and effort from the composer showing the effective values", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  const ada = async () => (await host.agents()).find((a) => a.id === "ada");

  await screen.findAllByText("加短信验证码");
  fireEvent.click(screen.getByRole("button", { name: "总负责" }));
  // An unset effort shows the model's own default rather than a placeholder.
  const model = await screen.findByRole("button", { name: "切换模型" });
  expect(model.textContent).toContain("claude-sonnet-4.5");
  expect(model.textContent).toContain("中");
  fireEvent.click(model);
  const modelItems = await screen.findAllByRole("menuitem");
  const unavailable = modelItems.find((item) => /claude-opus-5/.test(item.textContent ?? ""));
  expect(unavailable?.getAttribute("data-disabled")).toBe("true");
  expect(unavailable?.textContent).toContain("Requires Claude Code >= 2.2.0");
  fireEvent.click(modelItems.find((item) => /claude-opus-4\.5/.test(item.textContent ?? ""))!);
  await waitFor(async () => expect((await ada())?.model).toBe("claude-opus-4.5"));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "切换模型" }).textContent).toContain("高"),
  );
});

it("sets reasoning effort from the same picker as the model", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);

  await screen.findAllByText("加短信验证码");
  fireEvent.click(screen.getByRole("button", { name: "总负责" }));
  fireEvent.click(await screen.findByRole("button", { name: "切换模型" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "最高" }));
  await waitFor(async () =>
    expect((await host.agents()).find((a) => a.id === "ada")?.effort).toBe("max"),
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "切换模型" }).textContent).toContain("最高"),
  );
});

it("offers stop while a coordinator turn runs and turns into send once something is typed", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  const now = new Date().toISOString();
  host.state.runs.set("run-coord-live", {
    id: "run-coord-live",
    taskId: "",
    agentId: "ada",
    workspaceId: "ws-main",
    model: "claude-sonnet-4.5",
    effort: "",
    outcome: "running",
    startedAt: now,
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: now,
  });
  const say = vi.spyOn(host, "say");
  const stop = vi.spyOn(host, "stopRun").mockResolvedValue();
  render(<Workbench host={host} />);

  await screen.findAllByText("加短信验证码");
  fireEvent.click(screen.getByRole("button", { name: "总负责" }));
  fireEvent.click(await screen.findByRole("button", { name: "停止" }));
  await waitFor(() => expect(stop).toHaveBeenCalledWith("run-coord-live"));
  expect(screen.queryByRole("button", { name: "发送" })).toBeNull();

  fireEvent.change(screen.getByPlaceholderText(/补充说明/), { target: { value: "顺便补上测试" } });
  expect(screen.queryByRole("button", { name: "停止" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "发送" }));
  await waitFor(() =>
    expect(say.mock.calls[0]?.slice(0, 2)).toEqual([{ agentId: "ada" }, "顺便补上测试"]),
  );
});

it("renders pending coordinator questions inline and formats tool payloads cleanly", async () => {
  expect(formatToolName("align/brief_get")).toBe("align · brief_get");
  expect(summarize({})).toBe("");
  expect(summarize({ command: '/bin/zsh -lc "pnpm test"' })).toBe("pnpm test");

  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  const now = new Date().toISOString();
  host.state.runs.set("run-coord-1", {
    id: "run-coord-1",
    taskId: "",
    agentId: "ada",
    workspaceId: "ws-main",
    model: "claude-sonnet-4-5",
    effort: "",
    outcome: "waiting_human",
    startedAt: now,
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: now,
  });
  host.state.runs.set("run-channel-leak", {
    id: "run-channel-leak",
    taskId: "",
    conversationId: "conv-channel-1",
    agentId: "ada",
    workspaceId: "ws-main",
    model: "claude-sonnet-4-5",
    effort: "",
    outcome: "waiting_human",
    startedAt: now,
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: now,
  });
  const inboxSpy = vi.spyOn(host, "inbox").mockResolvedValue([
    {
      id: "ask-coord-1",
      kind: "question",
      runId: "run-coord-1",
      taskId: null,
      agentId: "ada",
      createdAt: now,
      title: "先发哪个环境？",
      body: "发布测试包",
      options: ["测试环境", "预发环境"],
    },
    {
      id: "ask-channel-leak",
      kind: "question",
      runId: "run-channel-leak",
      taskId: null,
      agentId: "ada",
      createdAt: now,
      title: "频道对话的问题不应泄漏",
      body: "channel scoped question",
      options: [],
    },
  ]);
  const resolveSpy = vi.spyOn(host, "resolveInbox").mockResolvedValue();
  render(<Workbench host={host} />);

  await screen.findAllByText("加短信验证码");
  fireEvent.click(screen.getByRole("button", { name: "总负责" }));
  expect(await screen.findByText("先发哪个环境？")).toBeTruthy();
  // The screen being left may still be fading out for a moment; wait for the one that stays.
  await waitFor(() => expect(screen.getAllByText("发布测试包")).toHaveLength(1));
  expect(screen.queryByText("频道对话的问题不应泄漏")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "测试环境" }));
  await waitFor(() => expect(resolveSpy).toHaveBeenCalledWith("ask-coord-1", "测试环境"));
  inboxSpy.mockRestore();
});

it("sends a picked file with the message and shows it in the conversation", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  const say = vi.spyOn(host, "say");
  render(<Workbench host={host} />);

  await screen.findAllByText("加短信验证码");
  fireEvent.click(screen.getByRole("button", { name: "总负责" }));
  const input = await screen.findByPlaceholderText(/描述一个目标/);
  const file = new File(["quarterly numbers"], "report.csv", { type: "text/csv" });
  fireEvent.change(screen.getByLabelText("选择要附加的文件"), { target: { files: [file] } });
  await screen.findByRole("button", { name: "移除文件 report.csv" });
  fireEvent.change(input, { target: { value: "看看这份数据" } });
  fireEvent.click(screen.getByRole("button", { name: "发送" }));

  await waitFor(() => expect(say).toHaveBeenCalledTimes(1));
  expect(say.mock.calls[0]![2]?.attachments).toEqual([
    { name: "report.csv", dataUrl: expect.stringMatching(/^data:text\/csv;base64,/) },
  ]);
  expect(await screen.findByRole("group", { name: "report.csv" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "保存副本" })).toBeTruthy();
});

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

it("sends a pasted image once as an attachment and shows it as a picture, not as text", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  const say = vi.spyOn(host, "say");
  render(<Workbench host={host} />);

  await screen.findAllByText("加短信验证码");
  fireEvent.click(screen.getByRole("button", { name: "总负责" }));
  const input = await screen.findByPlaceholderText(/描述一个目标/);
  const bytes = Uint8Array.from(atob(PNG.split(",")[1]!), (c) => c.charCodeAt(0));
  const file = new File([bytes], "red.png", { type: "image/png" });
  fireEvent.paste(input, {
    clipboardData: {
      items: [{ kind: "file", type: "image/png", getAsFile: () => file }],
      files: [file],
    },
  });
  // The thumbnail is in the composer until the message goes.
  expect(await screen.findByRole("img", { name: "red.png" })).toBeTruthy();

  fireEvent.change(input, { target: { value: "这是什么颜色" } });
  const send = screen.getByRole("button", { name: "发送" });
  fireEvent.click(send);
  fireEvent.click(send);

  await waitFor(() => expect(say).toHaveBeenCalledTimes(1));
  const [, text, options] = say.mock.calls[0]!;
  expect(text).toBe("这是什么颜色");
  expect(options?.attachments).toEqual([{ name: "red.png", dataUrl: PNG }]);
  // One picture card in the conversation (the composer's thumbnail is gone), and no path text.
  await waitFor(() => expect(screen.getAllByRole("img", { name: "red.png" })).toHaveLength(1));
  expect(screen.getAllByRole("group", { name: "red.png" })).toHaveLength(1);
  expect(screen.queryByText(/\.work\/assets/)).toBeNull();
  expect(screen.getAllByText("这是什么颜色")).toHaveLength(1);
});
