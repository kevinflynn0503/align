import type { PreviewCloseReceipt, PreviewSession, PreviewStatus } from "@align/contracts";
import { MockHost } from "@align/mock";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { Workbench } from "../../../index.js";
import { pendingPreviewReleases } from "../../../store/preview.js";

const PATH = "examples/live/Counter.tsx";
const session: PreviewSession = {
  id: "preview-1",
  url: "about:blank",
  channel: "page-channel",
  status: "ready",
  source: {
    resourceId: "live",
    title: "可运行组件",
    path: PATH,
    kind: "component",
    binding: {
      mode: "project",
      service: "loopback",
      repoRoot: "/mock",
      workspaceId: null,
      runId: null,
      workId: null,
      openedAt: "2026-09-12T00:00:00.000Z",
      version: {
        kind: "working-tree",
        branch: "main",
        head: "1234567890",
        tree: "tree",
        state: "state",
        dirtyPaths: [],
      },
    },
  },
  permissions: {} as PreviewSession["permissions"],
  runtime: {
    kind: "component-bundle",
    compiler: "esbuild",
    builtAt: "2026-09-12T00:00:00.000Z",
  },
};
let host: MockHost;

beforeEach(() => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  host.state.project = { ...host.state.project!, dataMode: "workflow", coordinatorId: null };
  host.state.runs.clear();
  host.state.files.set(
    PATH,
    "export default function Counter() { return <button>Real interaction</button> }",
  );
  host.contextResources = async () => [
    {
      id: "live",
      title: "可运行组件",
      path: PATH,
      kind: "component",
      ownerId: null,
      state: "reference",
      preview: { kind: "component" },
    },
  ];
});
let removeListener: (() => void) | undefined;
afterEach(() => {
  removeListener?.();
  removeListener = undefined;
  host.dispose();
  vi.restoreAllMocks();
});

function enablePreview(open = vi.fn(async () => session), activeSession = session) {
  const close = vi.fn(async (id: string): Promise<PreviewCloseReceipt> => ({
    id,
    status: "closed",
  }));
  const previewStatus = vi.fn(async (id: string): Promise<PreviewStatus> => ({
    id,
    status: "ready" as const,
    checkedAt: "2026-09-12T00:00:00.000Z",
    source: activeSession.source,
  }));
  // about:blank has no preview bridge. Acknowledge the first load of each mock
  // frame at load time, not after a potentially expensive screen query. Never
  // acknowledge subsequent navigations: the departure test exercises those.
  const loaded = new WeakSet<HTMLIFrameElement>();
  const onLoad = (event: Event) => {
    const frame = event.target;
    if (
      !(frame instanceof HTMLIFrameElement) ||
      frame.src !== activeSession.url ||
      loaded.has(frame)
    )
      return;
    loaded.add(frame);
    queueMicrotask(() => {
      if (frame.isConnected) send(frame, { type: "ready" });
    });
  };
  document.addEventListener("load", onLoad, true);
  removeListener = () => document.removeEventListener("load", onLoad, true);
  Object.assign(host, { openPreview: open, previewStatus, closePreview: close });
  return { open, previewStatus, close };
}

async function openContextResource(label: string) {
  const nav = within(await screen.findByRole("complementary", { name: "项目导航" }));
  await userEvent.click(nav.getByRole("button", { name: "Align" }));
  await userEvent.click(await screen.findByRole("button", { name: /^上下文/ }));
  const dir = within(await screen.findByRole("complementary", { name: "上下文目录" }));
  await userEvent.click(await dir.findByRole("button", { name: label }));
}

async function boot(label = "可运行组件") {
  render(<Workbench host={host} />);
  await openContextResource(label);
  return screen.findByRole("region", { name: "隔离页面预览" });
}

it("shows a registered dev-server starting state, runtime identity, and bounded crash logs", async () => {
  const devSession: PreviewSession = {
    ...session,
    id: "preview-dev",
    url: "about:blank",
    source: {
      ...session.source,
      resourceId: "dev",
      title: "项目开发服务",
      path: "package.json",
    },
    runtime: {
      kind: "dev-server",
      runner: "pnpm",
      script: "dev",
      readyAt: "2026-09-14T00:00:00.000Z",
      logs: ["VITE ready"],
    },
  };
  host.state.files.set("package.json", '{"scripts":{"dev":"vite"}}');
  host.contextResources = async () => [
    {
      id: "dev",
      title: "项目开发服务",
      path: "package.json",
      kind: "component",
      ownerId: null,
      state: "reference",
      preview: {
        kind: "dev-server",
        cwd: ".",
        script: "dev",
        runner: "pnpm",
        readyPath: "/",
        hostArg: "--host",
        portArg: "--port",
      },
    },
  ];
  let start!: (value: PreviewSession) => void;
  const opening = new Promise<PreviewSession>((resolve) => (start = resolve));
  const calls = enablePreview(
    vi.fn(() => opening),
    devSession,
  );
  render(<Workbench host={host} />);
  await openContextResource("项目开发服务");
  expect(await screen.findByText(/正在启动正式项目的项目开发服务/)).toBeTruthy();
  act(() => start(devSession));
  const frame = (await screen.findByTitle("项目开发服务 的运行预览")) as HTMLIFrameElement;
  send(frame, { type: "ready" });
  await waitFor(() => expect(screen.getAllByText("项目开发服务").length).toBeGreaterThan(1));
  calls.previewStatus.mockResolvedValueOnce({
    id: devSession.id,
    status: "exited",
    checkedAt: "2026-09-14T00:01:00.000Z",
    reason: "开发服务已退出（exit 7）",
    source: devSession.source,
    logs: ["VITE ready", "server crashed"],
  });
  expect(await screen.findByText("预览服务已失效")).toBeTruthy();
  expect(screen.getByText(/server crashed/)).toBeTruthy();
});

const send = (
  frame: HTMLIFrameElement,
  value: object,
  origin = "null",
  source: MessageEventSource | null = frame.contentWindow,
) =>
  act(() =>
    window.dispatchEvent(
      new MessageEvent("message", {
        source,
        origin,
        data: { scope: "align-preview", channel: session.channel, ...value },
      }),
    ),
  );

it("shows the live source and handles navigation, external links, errors, and exit", async () => {
  const calls = enablePreview();
  const tasks = await host.tasks();
  const writes = vi.spyOn(host, "writeFile");
  const preview = within(await boot());
  const frame = (await preview.findByTitle("可运行组件 的运行预览")) as HTMLIFrameElement;
  send(frame, { type: "external", url: "https://attacker.invalid" }, "https://attacker.invalid");
  send(frame, { type: "error", message: "wrong frame" }, "null", window);
  send(frame, { type: "external", url: { malicious: true } });
  expect(preview.queryByRole("alert")).toBeNull();
  send(frame, { type: "ready" });
  expect(preview.getByRole("status").textContent).toMatch(/运行/);
  expect(preview.getByText("真实 loopback 服务")).toBeTruthy();
  expect(preview.getByText("受控 TSX 编译")).toBeTruthy();
  send(frame, { type: "navigate", path: "/preview/preview-1/next.html" });
  expect(preview.getByText(/next\.html/)).toBeTruthy();
  send(frame, { type: "external", url: "https://example.com/help" });
  expect(preview.getByRole("link", { name: /外部/ })).toHaveProperty(
    "href",
    "https://example.com/help",
  );
  send(frame, { type: "resource_error", message: "missing.css" });
  expect(preview.getByRole("alert").textContent).toContain("missing.css");
  send(frame, { type: "error", message: "boom" });
  expect(preview.getByRole("alert").textContent).toContain("boom");
  calls.close.mockRejectedValueOnce(new Error("offline"));
  await userEvent.click(preview.getByRole("button", { name: "退出预览" }));
  expect((await screen.findByRole("status")).textContent).toContain("预览已退出");
  expect((await screen.findByRole("alert")).textContent).toContain("offline");
  expect(screen.queryByTitle("可运行组件 的运行预览")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "重试退出" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(calls.close).toHaveBeenCalledWith(session.id, host.state.project!.repoRoot);
  expect(writes).not.toHaveBeenCalled();
  expect(await host.tasks()).toEqual(tasks);
});

it("reports an unavailable host and keeps source plus the bundled preview available", async () => {
  enablePreview(vi.fn(async () => Promise.reject(new Error("entry missing"))));
  await boot();
  expect(await screen.findByText("无法编译这个组件")).toBeTruthy();
  expect((await screen.findByRole("alert")).textContent).toContain("entry missing");
  await userEvent.click(screen.getByRole("button", { name: "查看源码" }));
  expect(await screen.findByText(/Real interaction/)).toBeTruthy();
});

it("exits after a frame load that did not come from the authorized preview host", async () => {
  const calls = enablePreview();
  const preview = within(await boot());
  const frame = (await preview.findByTitle("可运行组件 的运行预览")) as HTMLIFrameElement;
  send(frame, { type: "ready" });
  fireEvent.load(frame);
  fireEvent.load(frame);
  expect(await screen.findByText("页面离开允许来源，预览已退出")).toBeTruthy();
  expect(calls.close).toHaveBeenCalledWith(session.id, host.state.project!.repoRoot);
});

it("removes a stale frame without relabeling its captured source", async () => {
  const calls = enablePreview();
  calls.close.mockRejectedValueOnce(new Error("release failed"));
  calls.previewStatus.mockResolvedValueOnce({
    id: session.id,
    status: "stale",
    checkedAt: "2026-09-12T00:01:00.000Z",
    reason: "candidate changed",
    source: session.source,
  });
  await boot();
  expect(await screen.findByText("预览来源已过期", undefined, { timeout: 5_000 })).toBeTruthy();
  expect(screen.getByText("正式项目")).toBeTruthy();
  expect(screen.getByText(/12345678/)).toBeTruthy();
  expect(screen.queryByTitle("可运行组件 的运行预览")).toBeNull();
  expect(calls.close).toHaveBeenCalledWith(session.id, host.state.project!.repoRoot);
  expect(screen.queryByRole("button", { name: "按当前来源重新打开" })).toBeNull();
  expect(calls.open).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole("button", { name: "重试退出" }));
  await userEvent.click(await screen.findByRole("button", { name: "重新打开预览" }));
  await waitFor(() => expect(calls.open).toHaveBeenCalledTimes(2));
});

it("confirms an exited readback when the close reply is lost", async () => {
  const calls = enablePreview();
  await boot();
  await waitFor(() => expect(calls.previewStatus).toHaveBeenCalled());
  calls.close.mockRejectedValueOnce(new Error("reply lost"));
  calls.previewStatus.mockResolvedValue({
    id: session.id,
    status: "exited",
    checkedAt: "2026-09-12T00:01:00.000Z",
    source: session.source,
  });
  await userEvent.click(screen.getByRole("button", { name: "退出预览" }));
  expect((await screen.findByRole("status")).textContent).toContain("预览已退出");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("retains an uncertain forced-unmount release and flushes it before the next preview", async () => {
  const calls = enablePreview();
  calls.close.mockRejectedValue(new Error("host offline"));
  const first = render(<Workbench host={host} />);
  await openContextResource("可运行组件");
  await screen.findByRole("region", { name: "隔离页面预览" });
  first.unmount();
  await waitFor(() => expect(pendingPreviewReleases()).toHaveLength(1));
  expect(pendingPreviewReleases()[0]).toMatchObject({
    sessionId: session.id,
    binding: session.source.binding,
    lastError: "host offline",
  });

  render(<Workbench host={host} />);
  await openContextResource("可运行组件");
  expect((await screen.findByRole("alert")).textContent).toContain("上一个预览仍未确认退出");
  expect(calls.open).toHaveBeenCalledTimes(1);
  calls.close.mockResolvedValue({ id: session.id, status: "already_closed" });
  await userEvent.click(screen.getByRole("button", { name: "重试" }));
  await screen.findByRole("region", { name: "隔离页面预览" });
  await waitFor(() => expect(pendingPreviewReleases()).toEqual([]));
  expect(calls.open).toHaveBeenCalledTimes(2);
});
