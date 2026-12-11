import { setLang } from "../../lib/i18n.js";
import type { PreviewSession, PreviewStatus } from "@align/contracts";
import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Workbench } from "../../index.js";

let host: MockHost;
afterEach(() => {
  setLang("zh");
  host?.dispose();
  vi.restoreAllMocks();
});

it("re-enables merge after a rejected operation and rechecks the displayed Run in its project", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const merge = vi.spyOn(host, "merge").mockRejectedValueOnce(new Error("candidate changed"));
  const check = vi.spyOn(host, "recheckReview");
  render(<Workbench host={host} />);
  fireEvent.click(await screen.findByRole("button", { name: "# 桌面外壳" }));
  fireEvent.click((await screen.findAllByText("侧栏折叠状态持久化"))[0]!);
  const detail = within(await screen.findByRole("complementary", { name: "任务详情" }));
  fireEvent.click(await detail.findByRole("button", { name: /个文件的改动/ }));
  const review = within(await screen.findByRole("complementary", { name: "运行详情" }));
  fireEvent.click(await review.findByRole("button", { name: "合并" }));
  await waitFor(() => expect(merge).toHaveBeenCalledOnce());
  await waitFor(() =>
    expect((review.getByRole("button", { name: "合并" }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(review.getByRole("button", { name: "重新检查" }));
  await waitFor(() => expect(check).toHaveBeenCalledWith("run-sidebar", root));
  await waitFor(() =>
    expect((review.getByRole("button", { name: "合并" }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(review.getByRole("button", { name: "合并" }));
  await waitFor(() => expect(merge).toHaveBeenCalledTimes(2));
  expect(merge.mock.calls[1]).toEqual(["run-sidebar", root]);
});

it("opens a registered page from the review with its fixed candidate binding", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const existing = (await host.reviews()).find((review) => review.runId === "run-sidebar")!;
  const reviewRecord = {
    ...existing,
    version: {
      candidateCommit: "1234567890abcdef",
      candidateTree: "candidate-tree",
      candidateState: "candidate-state",
      targetBranch: "main",
      targetCommit: "abcdef1234567890",
      checkedAt: "2026-09-12T00:00:00.000Z",
    },
  };
  host.state.reviews.set(reviewRecord.runId, reviewRecord);
  const run = (await host.runs()).find((entry) => entry.id === reviewRecord.runId)!;
  host.contextResources = async () => [
    {
      id: "candidate-page",
      title: "候选页面",
      path: "examples/candidate.html",
      kind: "html",
      ownerId: null,
      state: "reference",
    },
  ];
  const session: PreviewSession = {
    id: "candidate-preview",
    url: "about:blank",
    channel: "candidate-channel",
    status: "ready",
    source: {
      resourceId: "candidate-page",
      title: "候选页面",
      path: "examples/candidate.html",
      kind: "html",
      binding: {
        mode: "review",
        service: "loopback",
        repoRoot: root,
        workspaceId: run.workspaceId,
        runId: run.id,
        workId: reviewRecord.taskId,
        openedAt: "2026-09-12T00:00:00.000Z",
        version: { kind: "review", ...reviewRecord.version!, dirtyPaths: ["src/draft.js"] },
      },
    },
    permissions: {} as PreviewSession["permissions"],
  };
  const open = vi.fn(async () => session);
  const close = vi.fn(async (id: string) => ({ id, status: "closed" as const }));
  const previewStatus = vi.fn(async (id: string): Promise<PreviewStatus> => ({
    id,
    status: "ready" as const,
    checkedAt: "now",
  }));
  Object.assign(host, { openPreview: open, previewStatus, closePreview: close });
  render(<Workbench host={host} />);
  fireEvent.click(await screen.findByRole("button", { name: "# 桌面外壳" }));
  fireEvent.click((await screen.findAllByText("侧栏折叠状态持久化"))[0]!);
  const detail = within(await screen.findByRole("complementary", { name: "任务详情" }));
  fireEvent.click(await detail.findByRole("button", { name: /个文件的改动/ }));
  const review = within(await screen.findByRole("complementary", { name: "运行详情" }));
  fireEvent.click(await review.findByRole("button", { name: "预览受检页面" }));
  expect(await screen.findByRole("region", { name: "隔离页面预览" })).toBeTruthy();
  expect(open).toHaveBeenCalledWith(
    {
      resourceId: "candidate-page",
      source: { kind: "review", runId: run.id, workId: reviewRecord.taskId },
    },
    root,
  );
  expect(screen.getByText("受检候选")).toBeTruthy();
  expect(screen.getByText("包含未提交状态")).toBeTruthy();
  close.mockRejectedValueOnce(new Error("release failed"));
  fireEvent.click(screen.getByRole("button", { name: "返回审查" }));
  const overlay = within(await screen.findByRole("region", { name: "隔离页面预览" }));
  expect(overlay.getByRole("alert").textContent).toContain("release failed");
  close.mockRejectedValueOnce(new Error("reply lost"));
  previewStatus.mockResolvedValue({
    id: session.id,
    status: "exited",
    checkedAt: "later",
    source: session.source,
  });
  fireEvent.click(screen.getByRole("button", { name: "重试退出" }));
  expect(review.getByRole("button", { name: "合并" })).toBeTruthy();
});
