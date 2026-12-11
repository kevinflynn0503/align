import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Workbench } from "../index.js";

/*
 * The notification panel: what waits on a person above, what moved lately
 * below, newest first. It opens beside the place that is open — never as one.
 */

let host: MockHost;
afterEach(() => host?.dispose());

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

async function boot(configure?: (host: MockHost) => void) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  configure?.(host);
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  // the seed leaves one run in flight; let it finish so the queue stands still
  await host.settle();
  fireEvent.click(screen.getByRole("button", { name: "通知" }));
  return within(await screen.findByRole("complementary", { name: "通知" }));
}

describe("notification panel", () => {
  it("lists what waits on a person, counts it on the entry, and closes on Esc", async () => {
    const panel = await boot();
    const waiting = (await host.inbox()).length;
    expect(waiting).toBeGreaterThan(0);
    const queue = within(panel.getByRole("region", { name: "需要你" }));
    expect(queue.getAllByRole("listitem")).toHaveLength(waiting);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "通知" })).toBeNull());
  });

  it("says so when nothing waits", async () => {
    const panel = await boot((h) => {
      h.state.inbox.clear();
      h.state.runs.clear();
    });
    const queue = within(panel.getByRole("region", { name: "需要你" }));
    expect(queue.getByRole("status")).toBeTruthy();
    expect(queue.queryAllByRole("button")).toHaveLength(0);
  });

  it("tells what moved lately, newest first, and opens the task a line is about", async () => {
    const panel = await boot((h) => {
      const stamp = (id: string, updatedAt: string) =>
        h.state.tasks.set(id, { ...h.state.tasks.get(id)!, updatedAt });
      // declared in the other order in the seed, so only sorting puts them this way round
      stamp("t-theme-flash", minutesAgo(400));
      stamp("t-window-bounds", minutesAgo(1));
    });
    const feed = within(panel.getByRole("region", { name: "最近动态" }));
    const lines = feed.getAllByRole("button").map((line) => line.textContent ?? "");
    const newer = lines.findIndex((line) => line.includes("记住窗口位置与大小"));
    const older = lines.findIndex((line) => line.includes("深色主题启动闪白"));
    expect(newer).toBeGreaterThanOrEqual(0);
    expect(older).toBeGreaterThan(newer);
    fireEvent.click(feed.getByRole("button", { name: /深色主题启动闪白/ }));
    await screen.findByRole("complementary", { name: "任务详情" });
  });
});
