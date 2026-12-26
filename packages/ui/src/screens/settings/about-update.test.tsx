import { MockHost } from "@align/mock";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Workbench } from "../../index.js";
import type { PendingHost, UpdateState } from "../../lib/desktop.js";

let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
  delete window.alignDesktop;
});

it("downloads only on request, then offers the restart and shows a background service left behind", async () => {
  let pushState: (state: UpdateState) => void = () => undefined;
  let pushHost: (pending: PendingHost | null) => void = () => undefined;
  const downloadUpdate = vi.fn(
    async () => ({ kind: "downloading", version: "0.2.0", percent: 0 }) as const,
  );
  window.alignDesktop = {
    settings: async () => ({ notifications: true }),
    setSettings: async () => ({ notifications: true }),
    updateState: async () => ({
      version: "0.1.0",
      state: { kind: "available", version: "0.2.0" },
      auto: false,
      host: null,
    }),
    checkForUpdate: async () => ({ kind: "checking" }),
    downloadUpdate,
    onUpdate: (listener) => ((pushState = listener), () => undefined),
    onUpdateHost: (listener) => ((pushHost = listener), () => undefined),
  };
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(within(document.querySelector("aside")!).getByRole("button", { name: "设置" }));
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "设置分类" })).getByRole("button", {
      name: /^关于与更新/,
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "下载" }));
  expect(downloadUpdate).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "重启以更新" })).toBeNull();
  act(() => pushState({ kind: "ready", version: "0.2.0", notes: "" }));
  expect(screen.getByRole("button", { name: "重启以更新" })).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
  act(() => pushHost({ version: "0.1.0", liveRuns: 2 }));
  expect(screen.getByRole("status")).toBeTruthy();
});
