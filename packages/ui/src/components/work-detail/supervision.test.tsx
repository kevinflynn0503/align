import { setLang } from "../../lib/i18n.js";
import { MockHost } from "@align/mock";
import type { SupervisionReadback } from "@align/contracts";
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { StoreProvider, type Store, useStore } from "../../store.js";
import { WorkDetail } from "./index.js";

let host: MockHost;
let currentStore: Store | undefined;
function StoreProbe() {
  currentStore = useStore();
  return null;
}
afterEach(() => {
  setLang("zh");
  host?.dispose();
  currentStore = undefined;
  vi.restoreAllMocks();
});

it("shows readback state, omits unknown metrics and routes to execution evidence", async () => {
  host = new MockHost({ tickMs: 0 });
  localStorage.clear();
  const area = (await host.areas()).find((item) => item.owner)!;
  const task = await host.createTask({ title: "监督页面", areaId: area.id, goal: "第一方向" });
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <StoreProbe />
        <WorkDetail kind="task" id={task.id} />
      </StoreProvider>
    </MantineProvider>,
  );
  const section = within(
    (await screen.findByRole("heading", { name: "监督" })).closest("section")!,
  );
  expect(section.getByText("暂无运行记录")).toBeTruthy();
  act(() => setLang("en"));
  expect(await section.findByText("No runs yet")).toBeTruthy();
  expect(screen.getByText("just now")).toBeTruthy();
  act(() => setLang("zh"));
  expect(section.queryByText(/%|\$/)).toBeNull();
  expect(section.getByText(/最后确认/)).toBeTruthy();
  const rawTask = host.state.tasks.get(task.id)!;
  host.state.tasks.set(task.id, {
    ...rawTask,
    result: { summary: "文件方式结果", checks: [{ name: "formal gate", status: "failed" }] },
  });
  host.bus.emit("tasks", [task.id]);
  expect(await section.findByText("正式验收未通过：formal gate")).toBeTruthy();
  fireEvent.click(section.getByRole("button", { name: "打开工作结果" }));
  await waitFor(() => expect(currentStore?.panel).toMatchObject({ kind: "task", id: task.id }));
  host.state.tasks.set(task.id, rawTask);
  host.bus.emit("tasks", [task.id]);
  await waitFor(() => expect(section.queryByText(/formal gate/)).toBeNull());
  host.hold();
  const run = await host.dispatch(task.id);
  expect(await section.findByText("运行中")).toBeTruthy();
  expect(await section.findByRole("button", { name: "查看运行" })).toBeTruthy();
  host.state.inbox.set("question", {
    id: "question",
    kind: "question",
    runId: run.id,
    taskId: task.id,
    agentId: run.agentId,
    createdAt: new Date().toISOString(),
    title: "写到哪里",
    body: "需要你决定",
    options: [],
  });
  host.bus.emit("inbox", ["question"]);
  expect(await section.findByText("等待你处理")).toBeTruthy();
  fireEvent.click(section.getByRole("button", { name: "前往待处理" }));
  await waitFor(() => expect(currentStore?.nav).toBe("chat"));
  host.state.inbox.delete("question");
  host.bus.emit("inbox", ["question"]);
  await host.updateTask(task.id, { goal: "第二方向" });
  expect(await section.findByText("方向或输入已变化")).toBeTruthy();
  expect(section.getByText("执行依据已过期；请回到该工作重新执行，再检查候选结果。")).toBeTruthy();
  host.state.reviews.set(run.id, {
    runId: run.id,
    taskId: task.id,
    files: [],
    checks: [{ command: "pnpm test", exitCode: 1, tail: "failed" }],
    decision: "pending",
    rejectReason: null,
    decidedAt: null,
  });
  host.bus.emit("reviews", [run.id]);
  expect(await section.findByText("检查未通过：pnpm test")).toBeTruthy();
  fireEvent.click(section.getAllByRole("button", { name: "查看变更和检查" })[0]!);
  await waitFor(() =>
    expect(currentStore?.panel).toMatchObject({
      kind: "task",
      id: task.id,
      pane: "diff",
      runId: run.id,
    }),
  );
  host.release();
  await host.settle();
});

async function renderWith(change: (readback: SupervisionReadback) => SupervisionReadback) {
  host = new MockHost({ tickMs: 0 });
  localStorage.clear();
  const area = (await host.areas()).find((item) => item.owner)!;
  const task = await host.createTask({ title: "监督证据", areaId: area.id });
  const root = (await host.project())!.repoRoot;
  const readback = change(await host.supervisionSnapshot(task.id, root));
  vi.spyOn(host, "supervisionSnapshot").mockResolvedValue(readback);
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <StoreProbe />
        <WorkDetail kind="task" id={task.id} />
      </StoreProvider>
    </MantineProvider>,
  );
  return {
    section: within((await screen.findByRole("heading", { name: "监督" })).closest("section")!),
    task,
  };
}

it("opens only verified artifact paths and keeps adopted or removed evidence honest", async () => {
  const { section } = await renderWith((readback) => ({
    ...readback,
    snapshot: {
      ...readback.snapshot,
      evidence: [
        {
          id: "result:metadata",
          kind: "result",
          revision: "a".repeat(64),
          title: "可打开结果",
          status: "published",
          link: {
            kind: "result",
            id: "metadata",
            conversationId: "conversation",
            refId: "actual-note",
            path: ".work/notes/actual-note.md",
          },
        },
        {
          id: "result:removed",
          kind: "result",
          revision: "b".repeat(64),
          title: "已删除结果",
          status: "published",
          link: {
            kind: "result",
            id: "removed",
            conversationId: "conversation",
            refId: "removed-note",
          },
        },
        {
          id: "conclusion:adopted",
          kind: "conclusion",
          revision: "c".repeat(64),
          title: "已经采用的决定",
          status: "adopted",
          link: { kind: "conclusion", id: "adopted", workId: readback.snapshot.workId },
        },
        {
          id: "adoption:decision:core",
          kind: "content",
          revision: "d".repeat(64),
          title: "正式决定",
          status: "adopted",
          link: {
            kind: "content",
            id: "core",
            contentKind: "decision",
            path: ".work/decisions/core.md",
          },
        },
        {
          id: "adoption:note:removed",
          kind: "content",
          revision: "e".repeat(64),
          title: "已采用但当前已删除",
          status: "adopted",
          link: { kind: "content", id: "removed-note", contentKind: "note" },
        },
      ],
      handoff: {
        ...readback.snapshot.handoff,
        branch: "agent/supervised",
        candidateCommit: "f".repeat(40),
        completedEvidenceIds: ["result:metadata", "conclusion:adopted"],
        remainingEvidenceIds: ["check:pending"],
      },
    },
  }));
  expect(section.getByText("最近可核对结果")).toBeTruthy();
  expect(section.getAllByText("已采用")).toHaveLength(3);
  expect(section.getByText(/已保留 2 项结果，仍有 1 项未满足/)).toBeTruthy();
  fireEvent.click(section.getByRole("button", { name: "打开产物" }));
  await waitFor(() => expect(currentStore?.file).toBe(".work/notes/actual-note.md"));
  expect(currentStore?.file).not.toContain("metadata.md");
  fireEvent.click(section.getByRole("button", { name: "打开资料" }));
  await waitFor(() => expect(currentStore?.file).toBe(".work/decisions/core.md"));
  const removed = within(section.getByText("已删除结果").closest("li")!);
  expect(removed.queryByRole("button")).toBeNull();
  expect(removed.getByText("当前没有可直接打开的页面")).toBeTruthy();
  const removedAdoption = within(section.getByText("已采用但当前已删除").closest("li")!);
  expect(removedAdoption.queryByRole("button")).toBeNull();
});

it("opens the failed execution named by its evidence instead of a generic page", async () => {
  const { section, task } = await renderWith((readback) => ({
    ...readback,
    snapshot: {
      ...readback.snapshot,
      state: "failed",
      latestRun: {
        id: "failed-run",
        outcome: "failed",
        agentId: "worker",
        workspaceId: "workspace",
        startedAt: "2026-09-12T10:00:00.000Z",
        endedAt: "2026-09-12T10:01:00.000Z",
        lastActivityAt: "2026-09-12T10:01:00.000Z",
        summary: "CLI exited with code 1",
        evidenceId: "run:failed-run",
      },
      evidence: [
        {
          id: "run:failed-run",
          kind: "run",
          revision: "e".repeat(64),
          title: "CLI exited with code 1",
          link: { kind: "run", id: "failed-run", workId: readback.snapshot.workId },
        },
      ],
    },
  }));
  expect(section.getByText("执行失败")).toBeTruthy();
  expect(section.getByText("CLI exited with code 1")).toBeTruthy();
  fireEvent.click(section.getByRole("button", { name: "查看运行" }));
  await waitFor(() =>
    expect(currentStore?.panel).toMatchObject({
      kind: "task",
      id: task.id,
      tab: "chat",
      runId: "failed-run",
    }),
  );
});

it("shows material and scope before-and-after revisions with the confirmation time", async () => {
  const observedAt = "2026-09-12T12:34:56.000Z";
  const { section } = await renderWith((readback) => ({
    ...readback,
    snapshot: {
      ...readback.snapshot,
      state: "stale",
      observedAt,
      executionInput: {
        ...readback.snapshot.executionInput,
        status: "stale",
        stale: true,
        materials: [{ id: "context.md", revision: "2".repeat(64) }],
        recordedMaterials: [{ id: "context.md", revision: "1".repeat(64) }],
        scopes: [{ id: "auth", revision: "4".repeat(64) }],
        recordedScopes: [{ id: "auth", revision: "3".repeat(64) }],
      },
    },
  }));
  expect(section.getByText(/最后确认/).closest("time")?.dateTime).toBe(observedAt);
  fireEvent.click(section.getByText("受影响输入 2 项"));
  expect(section.getByText(/资料：context.md/)).toBeTruthy();
  expect(section.getByText(/作用域：auth/)).toBeTruthy();
  expect(section.getByText(/111111111111 → 222222222222/)).toBeTruthy();
  expect(section.getByText(/333333333333 → 444444444444/)).toBeTruthy();
});
