import { MockHost, STRESS } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { Workbench } from "../../index.js";

let host: MockHost;
beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});
async function boot(prepare: (host: MockHost) => void, stress = false) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true, stress });
  prepare(host);
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(screen.getByRole("button", { name: /^Agents/ }));
  await screen.findByRole("heading", { name: "小队" });
}
const card = (name: string) => within(screen.getByRole("article", { name }));

it("retries a failed batch read without inventing an idle Agent", async () => {
  let fail = true;
  const roots: string[] = [];
  await boot((host) => {
    const read = host.agentActivitySnapshot;
    vi.spyOn(host, "agentActivitySnapshot").mockImplementation((query, root) => {
      roots.push(root);
      return fail ? Promise.reject(new Error("snapshot unavailable")) : read(query, root);
    });
  });
  const cy = card("Cy");
  await cy.findByRole("alert");
  expect(cy.getByRole("button", { name: /查看 Cy 的状态：状态未知/ })).toBeTruthy();
  fail = false;
  fireEvent.click(cy.getByRole("button", { name: "重试" }));
  await cy.findByRole("button", { name: /查看 Cy 的状态：等你处理/ });
  expect(roots.every((root) => root === host.state.project?.repoRoot)).toBe(true);
});

it("keeps a failed history page visible and retries the same cursor on demand", async () => {
  let failed = false;
  const cursors: string[] = [];
  await boot((host) => {
    const read = host.agentActivityHistory;
    vi.spyOn(host, "agentActivityHistory").mockImplementation((query, root) => {
      if (query.cursor) {
        cursors.push(query.cursor);
        if (!failed) {
          failed = true;
          return Promise.reject(new Error("history unavailable"));
        }
      }
      return read(query, root);
    });
  }, true);
  fireEvent.click(card("Sable").getByRole("button", { name: "Sable" }));
  fireEvent.click(await screen.findByRole("tab", { name: "工作" }));
  const list = within(screen.getByRole("region", { name: "运行" }));
  const rows = () => list.getAllByRole("button", { name: /^(?!打开工作$|停止执行$).+/ });
  await waitFor(() => expect(rows()).toHaveLength(20));
  fireEvent.click(screen.getByRole("button", { name: "显示更多" }));
  await screen.findByRole("alert");
  expect(rows()).toHaveLength(20);
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  await waitFor(() => expect(rows()).toHaveLength(STRESS.sessions));
  expect(cursors).toHaveLength(2);
  expect(cursors[1]).toBe(cursors[0]);
});

it("cancels the exact live Run and reads its state back even without a wake-up", async () => {
  const stopped: string[] = [];
  await boot((host) => {
    vi.spyOn(host, "stopRun").mockImplementation(async (id) => {
      stopped.push(id);
      const run = host.state.runs.get(id)!;
      host.state.runs.set(id, { ...run, outcome: "stopped", endedAt: new Date().toISOString() });
    });
  });
  await card("Cy").findByRole("button", { name: /查看 Cy 的状态：等你处理/ });
  fireEvent.click(card("Cy").getByRole("button", { name: "Cy" }));
  const now = within(await screen.findByRole("region", { name: "正在做" }));
  fireEvent.click(now.getByRole("button", { name: "停止执行" }));
  await waitFor(() => expect(stopped).toEqual(["run-pwd"]));
  await waitFor(() => expect(now.queryByRole("button", { name: "停止执行" })).toBeNull());
  expect(host.state.tasks.get("t-pwd-timeout")?.status).toBe("waiting");
});

it("opens pending work from the member state without changing the parked execution", async () => {
  await boot(() => {});
  fireEvent.click(await card("Cy").findByRole("button", { name: /查看 Cy 的状态：等你处理/ }));
  const work = within(await screen.findByRole("complementary", { name: "运行详情" }));
  await work.findByRole("button", { name: "用代码里的常量" });
  expect(host.state.runs.get("run-pwd")?.outcome).toBe("waiting_human");
});

it("keeps a current Agent Run distinct from a newer foreign Run on the same work", async () => {
  await boot((host) => {
    const run = host.state.runs.get("run-pwd")!;
    const now = Date.now();
    const workspace = host.state.workspaces.get(run.workspaceId)!;
    host.state.workspaces.set(workspace.id, { ...workspace, branch: "OWN-RUN-BRANCH" });
    host.state.workspaces.set("foreign-workspace", {
      ...workspace,
      id: "foreign-workspace",
      branch: "FOREIGN-RUN-BRANCH",
    });
    host.state.runs.set(run.id, {
      ...run,
      startedAt: new Date(now - 1000).toISOString(),
    });
    host.state.runs.set("foreign-newer", {
      ...run,
      id: "foreign-newer",
      agentId: "ada",
      workspaceId: "foreign-workspace",
      startedAt: new Date(now - 500).toISOString(),
      endedAt: new Date(now).toISOString(),
      outcome: "done",
    });
    host.state.events.set(run.id, [
      ...(host.state.events.get(run.id) ?? []),
      { kind: "message", at: new Date(now).toISOString(), role: "agent", text: "OWN-RUN-RECEIPT" },
    ]);
    host.state.events.set("foreign-newer", [
      {
        kind: "message",
        at: new Date(now).toISOString(),
        role: "agent",
        text: "FOREIGN-RUN-RECEIPT",
      },
    ]);
  });
  const cy = card("Cy");
  await cy.findByRole("button", { name: /查看 Cy 的状态：等你处理/ });
  fireEvent.click(cy.getByRole("button", { name: /查看 Cy 的状态：/ }));
  const work = within(await screen.findByRole("complementary", { name: "运行详情" }));
  expect(await work.findByText("OWN-RUN-RECEIPT")).toBeTruthy();
  expect(work.queryByText("FOREIGN-RUN-RECEIPT")).toBeNull();
});

it("retries a failed card cancellation as the same command, then confirms readback", async () => {
  const stopped: string[] = [];
  await boot((host) => {
    host.state.inbox.clear();
    const stop = host.stopRun.bind(host);
    vi.spyOn(host, "stopRun").mockImplementation(async (id) => {
      stopped.push(id);
      if (stopped.length === 1) throw new Error("stop unavailable");
      await stop(id);
    });
  });
  fireEvent.click(card("Cy").getByRole("button", { name: "Cy" }));
  const now = within(await screen.findByRole("region", { name: "正在做" }));
  fireEvent.click(await now.findByRole("button", { name: "停止执行" }));
  await now.findByRole("alert");
  fireEvent.click(now.getByRole("button", { name: "重试" }));
  await waitFor(() => expect(stopped).toEqual(["run-pwd", "run-pwd"]));
  await waitFor(() => expect(now.queryByRole("button", { name: "停止执行" })).toBeNull());
});
