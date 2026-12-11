import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@align/contracts";

import { Workbench } from "../../index.js";

/* 执行工作区: the project page lists every dispatched worktree and cleans up what is merged. */

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

async function boot(prepare?: (host: MockHost) => void) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  prepare?.(host);
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
}

async function openWorkspaces() {
  const sidebar = within(screen.getByRole("complementary", { name: "项目导航" }));
  fireEvent.click(sidebar.getByRole("button", { name: "Align" }));
  fireEvent.click(await screen.findByRole("button", { name: "执行工作区" }));
}

describe("project workspaces", () => {
  it("retains a failed recovery action and confirms the restored checkout before closing it", async () => {
    let missing = true;
    const commit = "a".repeat(40);
    const restored: Workspace = {
      id: "recover",
      kind: "worktree",
      taskId: null,
      path: "/repo/.align-worktrees/recover",
      branch: "agent/recover",
      baseCommit: commit,
      dirty: false,
      setupPhase: "pending",
    };
    const restore = vi.fn(async (): Promise<Workspace> => {
      if (restore.mock.calls.length === 1) throw new Error("locked index");
      missing = false;
      return restored;
    });
    await boot((prepared) =>
      Object.assign(prepared, {
        restoreWorkspace: restore,
        workspaceUsage: async () => ({
          worktrees: [
            {
              workspaceId: restored.id,
              path: restored.path,
              taskId: null,
              bytes: 10,
              dirty: false,
              branch: restored.branch,
              commit,
              state: missing ? "missing" : "ready",
              recoverable: missing,
            },
          ],
          runs: { bytes: 20, runs: 1 },
        }),
      }),
    );
    await openWorkspaces();
    const recover = await screen.findByRole("button", { name: "恢复已提交内容" });
    fireEvent.click(recover);
    await screen.findByText("locked index");
    await waitFor(() => expect(recover).toHaveProperty("disabled", false));
    expect(missing).toBe(true);
    fireEvent.click(recover);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "恢复已提交内容" })).toBeNull(),
    );
    expect(restore).toHaveBeenCalledTimes(2);
    expect(restore.mock.calls[1]).toEqual([restored.id, commit, host.state.project!.repoRoot]);
    expect(missing).toBe(false);
  });
  it("lists the worktrees with their size and cleans up the merged ones", async () => {
    await boot();
    await openWorkspaces();
    const workspaces = within(screen.getByRole("main"));
    const before = (await host.workspaceUsage()).worktrees;
    expect(before.length).toBeGreaterThan(0);
    await waitFor(() => expect(workspaces.getByText(before[0]!.path)).toBeTruthy());

    fireEvent.click(workspaces.getByRole("button", { name: "清理已合并" }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "清理" }),
    );
    await waitFor(async () =>
      expect((await host.workspaceUsage()).worktrees.length).toBeLessThan(before.length),
    );
  });
});
