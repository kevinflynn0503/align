import { MockHost } from "@align/mock";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { setLang } from "../../lib/i18n.js";
import { Workbench } from "../../index.js";

let host: MockHost;
afterEach(() => {
  setLang("zh");
  host?.dispose();
});

async function openReview() {
  render(<Workbench host={host} />);
  fireEvent.click(await screen.findByRole("button", { name: "# 桌面外壳" }));
  fireEvent.click((await screen.findAllByText("侧栏折叠状态持久化"))[0]!);
  const detail = within(await screen.findByRole("complementary", { name: "任务详情" }));
  fireEvent.click(await detail.findByRole("button", { name: /个文件的改动/ }));
  return within(await screen.findByRole("complementary", { name: "运行详情" }));
}

it("shows the reviewer's verdict and findings beside the candidate", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  const review = await openReview();
  const verdict = within(await review.findByRole("region", { name: "审查结论" }));
  expect(verdict.getByText("审查通过")).toBeTruthy();
  expect(verdict.getByText(/restore 对损坏的状态文件没有测试/)).toBeTruthy();
});

it("starts a rejection from what the reviewer said must change", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  const existing = (await host.reviews()).find((r) => r.runId === "run-sidebar")!;
  host.state.reviews.set(existing.runId, {
    ...existing,
    verdicts: [
      {
        verdict: "changes_requested",
        summary: "缺少测试",
        findings: [
          { severity: "blocking", text: "没有覆盖损坏的状态文件", path: "window-state.ts" },
          { severity: "minor", text: "命名可以更清楚" },
        ],
        agentId: "ada",
        runId: "reviewer-run",
        at: "2026-09-12T00:00:00.000Z",
      },
    ],
  });
  const review = await openReview();
  expect(await review.findByText("审查要求修改")).toBeTruthy();
  fireEvent.click(review.getByRole("button", { name: "打回" }));
  const reason = (await review.findByPlaceholderText(/哪里需要改/)) as HTMLInputElement;
  expect(reason.value).toContain("没有覆盖损坏的状态文件");
  expect(reason.value).not.toContain("命名可以更清楚");
});
