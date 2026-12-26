import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { Workbench } from "./index.js";

let host: MockHost;
beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

const sidebar = () => within(screen.getByRole("complementary", { name: "项目导航" }));
const drawer = async (name = "任务详情") =>
  within(await screen.findByRole("complementary", { name }));
const tileOf = (name: string) =>
  within(within(screen.getByRole("main")).getByRole("article", { name }));

async function boot(seeded = true) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded });
  render(<Workbench host={host} />);
  if (seeded) {
    await screen.findByRole("complementary", { name: "项目导航" });
    await host.settle();
  }
}

describe("golden paths on the mock Host", () => {
  it("首次使用：opens a repository, creates the coordinator from the front desk, has it propose one work item and writes it", async () => {
    await boot(false);
    fireEvent.click(await screen.findByRole("button", { name: /打开仓库/ }));
    await screen.findByRole("list", { name: "步骤" });
    expect(await host.project()).not.toBeNull();
    await waitFor(async () => expect((await host.project())?.coordinatorId).toBeTruthy());
    expect((await host.areas()).filter((area) => area.workType !== "project")).toHaveLength(0);

    const brief = await screen.findByRole("textbox", { name: "想做什么？" });
    fireEvent.change(brief, { target: { value: "Check the docs" } });
    // Asking for exactly one task is the person's choice; a plain goal is planned as a tree.
    fireEvent.click(screen.getByRole("checkbox", { name: /只先做这一项/ }));
    const next = () => screen.getByRole("button", { name: "下一步" }) as HTMLButtonElement;
    await waitFor(() => expect(next().disabled).toBe(false));
    fireEvent.click(next());
    await waitFor(async () => {
      await host.settle();
      expect((await host.inbox()).some((i) => i.kind === "proposal")).toBe(true);
    });
    expect((await host.areas()).filter((area) => area.workType !== "project")).toHaveLength(0);

    await waitFor(() => expect(next().disabled).toBe(false));
    fireEvent.click(next());
    fireEvent.click(await screen.findByRole("button", { name: "写入并开始" }));
    await screen.findByRole("complementary", { name: "项目导航" });
    await waitFor(async () => expect(await host.tasks()).not.toHaveLength(0));
    expect(await host.inbox()).toHaveLength(0);
    const areas = (await host.areas()).filter((area) => area.workType !== "project");
    for (const a of areas) {
      expect(await screen.findByRole("button", { name: `# ${a.title}` })).toBeTruthy();
    }
  });

  it("派发与并发：hands two tasks across channels to two agents and both workstations are busy", async () => {
    await boot();
    host.hold();
    const jobs = [
      {
        channel: "# 登录与账户",
        id: "t-captcha-sms",
        title: "加短信验证码",
        agent: "ada",
        name: "Ada",
      },
      {
        channel: "# 桌面外壳",
        id: "t-theme-flash",
        title: "深色主题启动闪白",
        agent: "bob",
        name: "Bob",
      },
    ];
    for (const job of jobs) {
      fireEvent.click(sidebar().getByRole("button", { name: job.channel }));
      fireEvent.click(await screen.findByText(job.title));
      const panel = await drawer();
      fireEvent.click(await panel.findByRole("button", { name: new RegExp(`派给 ${job.name}`) }));
      await waitFor(async () =>
        expect((await host.runs()).find((r) => r.taskId === job.id)?.outcome).toBe("running"),
      );
      fireEvent.keyDown(window, { key: "Escape" });
    }

    fireEvent.click(sidebar().getByRole("button", { name: /^Agents/ }));
    await screen.findByRole("heading", { name: "小队" });
    for (const job of jobs) {
      const tile = tileOf(job.name);
      expect(tile.getByText("运行中")).toBeTruthy();
      fireEvent.click(tile.getByRole("button", { name: job.name }));
      const current = within(await screen.findByRole("region", { name: "正在做" }));
      expect((await current.findAllByText(job.title)).length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole("button", { name: "返回小队" }));
      await screen.findByRole("heading", { name: "小队" });
    }

    const live = (await host.runs()).filter((r) => r.outcome === "running");
    expect(live.map((r) => r.agentId).sort()).toEqual(jobs.map((j) => j.agent).sort());
    const workspaces = (await host.workspaces()).filter((w) => jobs.some((j) => j.id === w.taskId));
    expect(workspaces).toHaveLength(2);
    expect(new Set(workspaces.map((w) => w.path)).size).toBe(2);
    await host.settle();
  });

  it("拍板：an agent asks a question, inbox grows, the workstation answers and the run reaches review", async () => {
    await boot();
    const task = await host.createTask({
      title: "轮换 .env 里的密钥",
      areaId: "auth",
      workState: "ready",
    });
    fireEvent.click(sidebar().getByRole("button", { name: "# 登录与账户" }));
    fireEvent.click(await screen.findByText(task.title));
    const panel = await drawer();
    fireEvent.click(panel.getByRole("button", { name: /派给 Ada/ }));

    await waitFor(async () =>
      expect((await host.inbox()).some((i) => i.kind === "question" && i.taskId === task.id)).toBe(
        true,
      ),
    );
    fireEvent.keyDown(window, { key: "Escape" });

    fireEvent.click(sidebar().getByRole("button", { name: /^Agents/ }));
    await screen.findByRole("heading", { name: "小队" });
    const ada = tileOf("Ada");
    fireEvent.click(ada.getByRole("button", { name: /查看 Ada 的状态/ }));
    fireEvent.click(await screen.findByRole("button", { name: "用内存配置" }));

    await waitFor(async () =>
      expect((await host.inbox()).some((i) => i.taskId === task.id && i.kind === "question")).toBe(
        false,
      ),
    );
    await host.settle();
    await waitFor(async () =>
      expect((await host.tasks()).find((t) => t.id === task.id)?.status).toBe("review"),
    );
    expect((await host.reviews()).find((r) => r.taskId === task.id)?.decision).toBe("pending");
    expect((await host.inbox()).filter((i) => i.taskId === task.id).map((i) => i.kind)).toEqual([
      "report",
    ]);
  });

  it("审查：opens the change of a task in review, sees diff and checks, merges, and the task is done", async () => {
    await boot();
    const id = "t-sidebar-persist";
    const title = "侧栏折叠状态持久化";
    fireEvent.click(sidebar().getByRole("button", { name: "# 桌面外壳" }));
    fireEvent.click(await screen.findByText(title));
    fireEvent.click((await drawer()).getByRole("button", { name: /个文件的改动/ }));
    const panel = await drawer("运行详情");

    const review = (await host.reviews()).find((r) => r.taskId === id)!;
    expect(review.decision).toBe("pending");
    for (const f of review.files) await panel.findByText(f.path);
    for (const c of review.checks)
      expect(panel.getByRole("button", { name: new RegExp(c.command) })).toBeTruthy();

    fireEvent.click(panel.getByRole("button", { name: /合并/ }));
    await waitFor(async () =>
      expect((await host.tasks()).find((t) => t.id === id)?.status).toBe("done"),
    );
    expect((await host.reviews()).find((r) => r.taskId === id)?.decision).toBe("merged");
    expect((await host.workspaces()).some((w) => w.taskId === id)).toBe(false);
  });

  it("打回：rejects the change with a reason, the agent hears it in the conversation, and a new run starts", async () => {
    await boot();
    const id = "t-sidebar-persist";
    const reason = "缺少迁移旧状态文件的分支";
    const runsBefore = (await host.runs()).filter((r) => r.taskId === id);
    expect(runsBefore).toHaveLength(1);

    fireEvent.click(sidebar().getByRole("button", { name: "# 桌面外壳" }));
    fireEvent.click(await screen.findByText("侧栏折叠状态持久化"));
    fireEvent.click((await drawer()).getByRole("button", { name: /个文件的改动/ }));
    const panel = await drawer("运行详情");
    fireEvent.click(panel.getByRole("button", { name: "打回" }));
    fireEvent.change(panel.getByPlaceholderText(/哪里需要改/), { target: { value: reason } });
    fireEvent.click(panel.getByRole("button", { name: "打回" }));

    await waitFor(async () => {
      const review = (await host.reviews()).find((r) => r.runId === runsBefore[0]!.id);
      expect(review?.decision).toBe("rejected");
      expect(review?.rejectReason).toBe(reason);
      expect(review?.rejectDelivery).toBe("started");
    });
    await waitFor(async () =>
      expect((await host.runs()).filter((r) => r.taskId === id)).toHaveLength(2),
    );
    const next = (await host.runs()).find((r) => r.taskId === id && r.id !== runsBefore[0]!.id)!;
    expect(next.agentId).toBe(runsBefore[0]!.agentId);
    const heard = (await host.taskTimeline(id)).filter(
      (e) => e.kind === "message" && e.role === "human" && e.text.includes(reason),
    );
    expect(heard.some((e) => e.runId === next.id)).toBe(true);

    fireEvent.click(panel.getByRole("button", { name: "会话" }));
    expect((await panel.findAllByText(new RegExp(reason))).length).toBeGreaterThan(0);
    expect(await panel.findByText(new RegExp(`${reason}.*原因已交给执行者`))).toBeTruthy();
    await host.settle();
  });

  it("继续：a task the person stopped says who worked on it last and carries on in the same run line", async () => {
    await boot();
    // Keep the first run live until the user can actually press Stop.
    host.hold();
    const task = await host.createTask({
      title: "整理登录日志",
      areaId: "auth",
      workState: "ready",
    });
    fireEvent.click(sidebar().getByRole("button", { name: "# 登录与账户" }));
    fireEvent.click(await screen.findByText(task.title));
    const panel = await drawer();
    fireEvent.click(panel.getByRole("button", { name: /派给 Ada/ }));
    fireEvent.click(await panel.findByRole("button", { name: "停止" }));

    expect(await panel.findByText(/上次：Ada · 已停止/)).toBeTruthy();
    expect(panel.getByRole("button", { name: "重新开始" })).toBeTruthy();
    const before = (await host.runs()).filter((r) => r.taskId === task.id).length;
    fireEvent.click(panel.getByRole("button", { name: /继续/ }));
    await waitFor(async () =>
      expect((await host.runs()).filter((r) => r.taskId === task.id)).toHaveLength(before + 1),
    );
    await host.settle();
  });
});
