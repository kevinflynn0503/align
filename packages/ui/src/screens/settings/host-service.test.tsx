import type { HostServiceStatus } from "@align/contracts";
import { MockHost } from "@align/mock";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Workbench } from "../../index.js";

let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
  delete window.alignDesktop;
});

it("protects busy service controls, reads receipts back and offers Start after a manual stop", async () => {
  let state: HostServiceStatus = {
    phase: "running",
    desiredRunning: true,
    pid: 42,
    version: "test",
    startedAt: null,
    liveRuns: 1,
    openProjects: 2,
    observedAt: new Date().toISOString(),
    error: null,
    mode: "standalone",
    idleExitMs: 600000,
  };
  const status = vi.fn(async () => state);
  const control = vi.fn(async (action: "start" | "stop" | "restart") => {
    const before = state;
    state = {
      ...state,
      pid: action === "stop" ? null : 43,
      desiredRunning: action !== "stop",
      phase: action === "stop" ? "stopped" : "idle",
    };
    return {
      id: action,
      action,
      accepted: true,
      reason: action === "stop" ? "stopped" : "started",
      before,
      after: state,
    } as const;
  });
  window.alignDesktop = {
    settings: async () => ({ notifications: true }),
    setSettings: async () => ({ notifications: true }),
    hostServiceStatus: status,
    controlHostService: control,
    hostServiceLog: async () => ({
      text: "INFO ready\nERROR failed",
      available: true,
      truncated: false,
      readAt: new Date().toISOString(),
    }),
  };
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(within(document.querySelector("aside")!).getByRole("button", { name: "设置" }));
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "设置分类" })).getByRole("button", {
      name: /^后台服务/,
    }),
  );
  const stop = await screen.findByRole("button", { name: "停止服务" });
  expect(stop).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "重启服务" })).toHaveProperty("disabled", true);
  state = { ...state, phase: "idle", liveRuns: 0 };
  fireEvent.click(screen.getByRole("button", { name: "刷新状态" }));
  await waitFor(() => expect(stop).toHaveProperty("disabled", false));
  fireEvent.click(stop);
  await waitFor(() => expect(control).toHaveBeenCalledWith("stop"));
  const start = screen.getByRole("button", { name: "启动服务" });
  await waitFor(() => expect(start).toHaveProperty("disabled", false));
  fireEvent.click(start);
  await waitFor(() => expect(control).toHaveBeenCalledWith("start"));
  expect(status.mock.calls.length).toBeGreaterThan(2);
  fireEvent.click(screen.getByRole("button", { name: "查看服务日志" }));
  await waitFor(() =>
    expect(screen.getByLabelText("服务日志").textContent).toContain("INFO ready"),
  );
  fireEvent.change(screen.getByRole("combobox", { name: "日志级别" }), {
    target: { value: "error" },
  });
  expect(screen.getByLabelText("服务日志").textContent).toContain("ERROR failed");
  expect(screen.getByLabelText("服务日志").textContent).not.toContain("INFO ready");
});
