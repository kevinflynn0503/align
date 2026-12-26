import type { Host, Run, Task } from "@align/contracts";
import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { StoreProvider } from "../../store.js";
import { BlackboardFeed } from "./blackboard-feed.js";

let host: MockHost;
afterEach(() => {
  host?.dispose();
});

function renderBoard(customHost: Host, scopeId = "auth") {
  localStorage.clear();
  return render(
    <MantineProvider>
      <StoreProvider host={customHost}>
        <BlackboardFeed scopeType="channel" scopeId={scopeId} />
      </StoreProvider>
    </MantineProvider>,
  );
}

const rail = () => within(screen.getByRole("complementary", { name: "待我处理" }));

const run = (id: string, taskId: string, agentId: string, queued = false): Run => {
  const now = new Date().toISOString();
  return {
    ...{ id, taskId, channelId: "auth", agentId, workspaceId: "", model: "", effort: "" },
    ...{ outcome: "running", startedAt: now, endedAt: null, summary: null, changedFiles: 0 },
    lastActivity: now,
    ...(queued ? { queued: true } : {}),
  };
};

describe("BlackboardFeed", () => {
  it("shows a pending question for this channel in the action rail and clears it once answered", async () => {
    host = new MockHost({ tickMs: 0, seeded: true });
    renderBoard(host);

    expect(await rail().findByText(/RESET_LINK_TTL=900/)).toBeTruthy();
    fireEvent.click(rail().getByRole("button", { name: "用代码里的常量" }));

    await waitFor(() => expect(rail().queryByText(/RESET_LINK_TTL=900/)).toBeNull());
    expect((await host.inbox()).some((i) => i.id === "inbox-pwd-env")).toBe(false);
  });

  it("when idle shows no agent cards, keeps progress logs out, and lists blockers and handoffs", async () => {
    host = new MockHost({ tickMs: 0, seeded: true });
    const agents = (await host.agents()).filter((a) => !a.archived);
    const [author, bystander] = agents;
    const post = (kind: "progress" | "blocker" | "handoff", summary: string) =>
      host.postBoardEntry({
        ...{ scopeType: "channel", scopeId: "auth", kind, authorAgentId: author!.id, summary },
      });
    await post("progress", "routine-progress-note");
    await post("blocker", "oauth-secret-missing-blocker");
    await post("handoff", "ready-for-review-handoff");

    const idleHost: Host = Object.assign(Object.create(host), {
      runs: async (): Promise<readonly Run[]> => [],
      inbox: async () => [],
    });
    renderBoard(idleHost);

    expect(await screen.findByText("ready-for-review-handoff")).toBeTruthy();
    expect(screen.getAllByText("oauth-secret-missing-blocker").length).toBeGreaterThan(0);
    expect(rail().getByRole("button", { name: "问总负责" })).toBeTruthy();
    expect(screen.getByText("全部空闲")).toBeTruthy();
    expect(screen.queryByText("routine-progress-note")).toBeNull();
    expect(screen.queryByRole("button", { name: /过程日志/ })).toBeNull();
    expect(screen.queryByText(bystander!.name)).toBeNull();
  });

  it("lists live and queued runs and tasks waiting on an unmet prerequisite", async () => {
    host = new MockHost({ tickMs: 0, seeded: true });
    const worker = (await host.agents()).find((a) => !a.archived)!;
    const a = await host.createTask({ title: "Auth API Contract", areaId: "auth" });
    const b = await host.createTask({ title: "Auth Login UI", areaId: "auth" });
    const dependency = { id: a.id, title: a.title, state: "in_progress", fulfilled: false };
    const tasks: Task[] = (await host.tasks()).map((t) =>
      t.id === b.id
        ? { ...t, dependsOn: [a.id], dependencies: [{ ...dependency, revision: "rev-1" }] }
        : t,
    );
    const activeHost: Host = Object.assign(Object.create(host), {
      runs: async () => [
        run("run-live", a.id, worker.id),
        run("run-queued", b.id, worker.id, true),
      ],
      tasks: async () => tasks,
    });
    renderBoard(activeHost);

    const live = within(await screen.findByRole("region", { name: "正在进行" }));
    expect(live.getByText("Auth API Contract")).toBeTruthy();
    expect(live.getByText("Auth Login UI")).toBeTruthy();
    const waiting = within(screen.getByRole("region", { name: "等待前置" }));
    expect(waiting.getByText("Auth Login UI")).toBeTruthy();
    expect(waiting.getByText("等待 Auth API Contract")).toBeTruthy();
  });

  it("keeps the historical recipient, filters completion and reverses the same task history", async () => {
    host = new MockHost({ seeded: true, tickMs: 0 });
    const [a, b] = (await host.agents()).filter((agent) => !agent.archived);
    const task = await host.createTask({
      areaId: "auth",
      title: "Callback retries",
      assignee: { kind: "agent", id: a!.id },
    });
    await host.updateTask(task.id, { assignee: { kind: "agent", id: b!.id } });
    await host.updateTask(task.id, { status: "done" });
    renderBoard(host);
    const log = within(await screen.findByRole("region", { name: "协同记录" }));
    const history = () =>
      log
        .getAllByRole("article")
        .filter((el) => within(el).queryByRole("button", { name: task.title }));
    await waitFor(() => expect(history()).toHaveLength(3));
    expect(within(history()[0]!).queryByText(b!.name)).toBeNull();
    expect(within(history()[1]!).getByText(a!.name)).toBeTruthy();
    expect(within(history()[1]!).getByText(b!.name)).toBeTruthy();
    fireEvent.click(log.getByRole("button", { name: "从早到晚" }));
    expect(within(history()[0]!).getByText(b!.name)).toBeTruthy();
    fireEvent.click(log.getByRole("button", { name: "已完成" }));
    expect(history()).toHaveLength(1);
    expect(within(history()[0]!).queryByText(a!.name)).toBeNull();
    fireEvent.click(log.getByRole("button", { name: "全部" }));
    expect(history()).toHaveLength(3);
  });
});
