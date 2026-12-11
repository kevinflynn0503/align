import { MantineProvider } from "@mantine/core";
import { MockHost } from "@align/mock";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StoreProvider, useStore } from "../store.js";
import { theme } from "../theme.js";
import { DetailModals } from "./index.js";

let host: MockHost;
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

function Sources({ taskId }: { taskId: string }) {
  const store = useStore();
  return (
    <>
      <button
        onClick={() =>
          store.open(
            { kind: "task", id: taskId, tab: "chat", runId: "historical-run" },
            { newTab: true },
          )
        }
      >
        查看旧运行
      </button>
      <DetailModals inline />
    </>
  );
}

it("opens the requested run and review, preserves it after remount and keeps historical actions read-only", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  const current = (await host.runs()).find((run) => run.id === "run-sidebar")!;
  const old = {
    ...current,
    id: "historical-run",
    startedAt: "2025-01-01T00:00:00Z",
    endedAt: "2025-01-01T00:01:00Z",
    outcome: "done" as const,
  };
  host.state.runs.set(old.id, old);
  host.state.events.set(old.id, [
    { kind: "message", role: "agent", text: "旧轮独有说明", at: old.startedAt },
  ]);
  host.state.events.set(current.id, [
    { kind: "message", role: "agent", text: "新轮独有说明", at: current.startedAt },
  ]);
  const review = (await host.reviews()).find((item) => item.runId === current.id)!;
  host.state.reviews.set(old.id, {
    ...review,
    runId: old.id,
    version: review.version ?? {
      candidateCommit: "1".repeat(40),
      candidateTree: "2".repeat(40),
      candidateState: "clean",
      targetBranch: "main",
      targetCommit: "3".repeat(40),
      checkedAt: "now",
    },
    files: [
      {
        path: "old-only.ts",
        additions: 1,
        deletions: 1,
        patch: "@@ -1 +1 @@\n-before\n+historical-value",
      },
    ],
  });
  const merge = vi.spyOn(host, "merge");
  const recheck = vi.spyOn(host, "recheckReview");
  const app = () => (
    <MantineProvider theme={theme}>
      <StoreProvider host={host}>
        <Sources taskId={current.taskId} />
      </StoreProvider>
    </MantineProvider>
  );
  const mounted = render(app());
  fireEvent.click(screen.getByRole("button", { name: "查看旧运行" }));
  const panel = within(await screen.findByRole("complementary", { name: "运行详情" }));
  await panel.findByText("旧轮独有说明");
  expect(panel.queryByText("新轮独有说明")).toBeNull();
  expect(panel.queryByRole("textbox")).toBeNull();
  fireEvent.click(panel.getByRole("button", { name: "改动 1" }));
  await panel.findByText("old-only.ts");
  expect(panel.queryByRole("button", { name: "合并" })).toBeNull();
  expect(panel.queryByRole("button", { name: "重新检查" })).toBeNull();
  expect(panel.queryByRole("button", { name: "预览受检页面" })).toBeNull();
  mounted.unmount();
  render(app());
  const restored = within(await screen.findByRole("complementary", { name: "运行详情" }));
  await restored.findByText("old-only.ts");
  fireEvent.click(restored.getByRole("button", { name: "会话" }));
  await restored.findByText("旧轮独有说明");
  fireEvent.click(restored.getByRole("button", { name: "打开当前会话" }));
  await restored.findByText("新轮独有说明");
  expect(restored.getByRole("textbox")).toBeTruthy();
  expect(merge).not.toHaveBeenCalled();
  expect(recheck).not.toHaveBeenCalled();
});
