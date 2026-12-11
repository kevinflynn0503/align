import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Workbench } from "../../index.js";

/*
 * First run (onboarding.md §2): front desk → first project → project setup (读材料, 搭建, 确认)
 * → the workbench. Every journey runs against the mock Host and reads state back from it.
 */

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

const click = (name: string | RegExp, role: "button" | "radio" | "checkbox" = "button") =>
  fireEvent.click(screen.getByRole(role, { name }));
const stepBar = () => screen.findByRole("list", { name: "步骤" });
const currentStep = async () =>
  within(await stepBar()).getByRole("listitem", { current: "step" }).textContent;

async function boot(
  options: ConstructorParameters<typeof MockHost>[0] = {},
  prepare?: (host: MockHost) => Promise<void>,
) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: false, frontDesk: null, ...options });
  await prepare?.(host);
  return render(<Workbench host={host} />);
}

/** Front desk accepted as recommended, then the first suggested repository opened. */
async function openSuggestedProject(name = "side-project") {
  fireEvent.click(await screen.findByRole("button", { name: "用这个" }));
  fireEvent.click(await screen.findByRole("button", { name }));
  await stepBar();
}
const root = async () => (await host.project())!.repoRoot;
const proposalArrives = () =>
  waitFor(async () => {
    await host.settle();
    expect((await host.inbox()).some((i) => i.kind === "proposal")).toBe(true);
  });

/** 读材料 for an empty repository: say what to make, then 下一步. */
async function describeGoal(goal: string, single = false) {
  const box = await screen.findByRole("textbox", { name: "想做什么？" });
  fireEvent.change(box, { target: { value: goal } });
  if (single) click(/只先做这一项/, "checkbox");
  await nextStep();
}
const nextStep = async () => {
  await waitFor(() =>
    expect((screen.getByRole("button", { name: "下一步" }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: "下一步" }));
};

describe("the front desk", () => {
  it("recommends a usable CLI, saves it with 用这个 and moves on to the first project", async () => {
    await boot();
    const card = within(await screen.findByRole("region", { name: "前台智能体" }));
    expect(card.getByText(/推荐 Claude Code/)).toBeTruthy();
    expect(card.queryByRole("button", { name: "换一个" })).toBeNull();
    expect(await host.frontDesk()).toBeNull();
    fireEvent.click(card.getByRole("button", { name: "用这个" }));
    await screen.findByRole("button", { name: "side-project" });
    expect(await host.frontDesk()).toMatchObject({ runtime: "claude", model: "claude-opus-4.5" });
  });

  it("opens one compact picker and updates the card with the CLI, model and effort chosen", async () => {
    await boot();
    const card = within(await screen.findByRole("region", { name: "前台智能体" }));
    fireEvent.click(card.getByRole("button", { name: "选择 Agent 和模型" }));
    fireEvent.click(await screen.findByRole("radio", { name: /^Codex/ }));
    const popup = screen;
    const models = within(await screen.findByRole("radiogroup", { name: "模型" })).getAllByRole(
      "radio",
    );
    expect(models.length).toBeGreaterThan(0);
    fireEvent.click(models[models.length - 1]!);
    const efforts = within(popup.getByRole("radiogroup", { name: "推理强度" }));
    expect(efforts.getByRole("radio", { name: "默认" })).toBeTruthy();
    fireEvent.click(efforts.getByRole("radio", { name: "默认" }));
    const picked = {
      model: models[models.length - 1]!.textContent ?? "",
    };
    expect(card.getByRole("button", { name: "选择 Agent 和模型" }).textContent).toContain(
      picked.model,
    );
    fireEvent.click(card.getByRole("button", { name: "用这个" }));
    await screen.findByRole("button", { name: "side-project" });
    const saved = await host.frontDesk();
    expect(saved).toMatchObject({ runtime: "codex", effort: "" });
    expect(saved?.model).toBeTruthy();
    expect(saved?.model).not.toBe("claude-opus-4.5");
  });

  it("finds a model across CLIs with the search box", async () => {
    await boot();
    fireEvent.click(await screen.findByRole("button", { name: "选择 Agent 和模型" }));
    const search = await screen.findByRole("textbox", { name: "搜索 Agent 和模型" });
    await screen.findByRole("radio", { name: /^Codex/ });
    fireEvent.change(search, { target: { value: "codex" } });
    expect(screen.getAllByRole("radio").length).toBeGreaterThan(0);
    fireEvent.change(search, { target: { value: "no-such-model-xyz" } });
    expect(await screen.findByText("没有匹配项")).toBeTruthy();
  });

  it("names the other CLI that will review when two are usable", async () => {
    await boot();
    expect(await screen.findByText(/审查会自动交给/)).toBeTruthy();
  });

  it("shows the sign-in command and checks again when no CLI is usable", async () => {
    await boot();
    await screen.findByRole("region", { name: "前台智能体" });
    for (const [id, info] of host.state.runtimes)
      host.state.runtimes.set(id, { ...info, status: "unauthenticated" });
    host.bus.emit("runtimes");
    const probe = vi.spyOn(host, "probeRuntimes");
    expect(await screen.findByText("claude auth login")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "用这个" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重新检测" }));
    await waitFor(() => expect(probe).toHaveBeenCalled());
  });

  it("is skipped when a front desk is already saved", async () => {
    await boot({ frontDesk: { runtime: "codex", model: "", effort: "" } });
    expect(await screen.findByRole("button", { name: "打开仓库…" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "用这个" })).toBeNull();
    // a second or later project starts at choosing it
    expect(await screen.findByRole("button", { name: "side-project" })).toBeTruthy();
  });
});

describe("the first project", () => {
  it("lists the repositories used with AI before, and hides the list when there are none", async () => {
    await boot({ frontDesk: { runtime: "claude", model: "", effort: "" } });
    expect(await screen.findByText("你最近用 AI 打开过的仓库")).toBeTruthy();
    expect(screen.getByRole("button", { name: "notes-app" })).toBeTruthy();
    host.dispose();
    await boot({ frontDesk: { runtime: "claude", model: "", effort: "" } });
    vi.spyOn(host, "suggestedRepositories").mockResolvedValue([]);
    host.bus.emit("project");
    await screen.findByRole("button", { name: "打开仓库…" });
  });

  it("opens a suggested repository, creates the coordinator from the front desk and starts at 读材料", async () => {
    await boot();
    await openSuggestedProject();
    expect((await host.project())?.repoRoot).toBe("/Users/me/side-project");
    expect(await currentStep()).toBe("读材料");
    await waitFor(async () => {
      const agents = await host.agents();
      expect(agents).toHaveLength(1);
      expect(agents[0]).toMatchObject({ role: "coordinator", runtime: "claude" });
      expect((await host.project())?.coordinatorId).toBe(agents[0]!.id);
    });
    expect(await host.runs()).toHaveLength(0);
  });
});

describe("project setup", () => {
  it("goes from the front desk to the workbench: 读材料, 搭建, 确认, 写入并开始", async () => {
    await boot();
    await openSuggestedProject();
    // the quick-action chips above the composer own the suggestions; the card has none
    expect(screen.queryByRole("button", { name: "搭好项目脚手架" })).toBeNull();
    await describeGoal("搭好项目脚手架");
    await proposalArrives();
    // nothing is written until the person confirms
    expect((await host.areas()).filter((area) => area.workType !== "project")).toHaveLength(0);
    expect(await currentStep()).toBe("搭建");

    await nextStep();
    expect(await currentStep()).toBe("确认");
    expect(await screen.findByRole("region", { name: "工作提议" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "智能体" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "写入并开始" }));

    await waitFor(() => expect(screen.queryByRole("region", { name: "预览" })).toBeNull());
    await screen.findByRole("complementary", { name: "项目导航" });
    const request = (await host.readOnboarding(await root())).state!.requests[0]!;
    expect(request).toMatchObject({ intent: "project_plan", brief: "搭好项目脚手架" });
    const written = (await host.areas()).filter((area) => area.workType !== "project");
    expect(written.length).toBeGreaterThan(1);
    expect((await host.agents()).length).toBeGreaterThan(1);
    expect((await host.readOnboarding(await root())).state!.flow.dismissed).toBe(true);
    // the coordinator reports in its conversation; no task is dispatched by itself
    await waitFor(async () => {
      await host.settle();
      expect((await host.runs()).filter((run) => !run.taskId).length).toBeGreaterThan(1);
    });
    expect((await host.runs()).filter((run) => run.taskId)).toHaveLength(0);
  }, 20_000);

  it("proposes one work item when the person asks for only one", async () => {
    await boot();
    await openSuggestedProject();
    await describeGoal("Check the docs", true);
    await proposalArrives();
    await nextStep();
    fireEvent.click(await screen.findByRole("button", { name: "写入并开始" }));
    await waitFor(async () => {
      const state = (await host.readOnboarding(await root())).state!;
      expect(state.requests[0]!.intent).toBe("first_work");
      expect(state.firstAcceptedWork?.tasks).toHaveLength(1);
    });
  });

  it("hands only the kept channels and work to the Host", async () => {
    await boot();
    await openSuggestedProject();
    await describeGoal("Make the quick-start guide reproducible");
    await proposalArrives();
    await nextStep();
    const plan = within(await screen.findByRole("region", { name: "工作提议" }));
    const accepted = vi.spyOn(host, "acceptProposal");
    const tasks = plan.getAllByRole("checkbox");
    fireEvent.click(tasks[0]!);
    fireEvent.click(screen.getByRole("button", { name: "写入并开始" }));
    await waitFor(() => expect(accepted).toHaveBeenCalledOnce());
    expect(accepted.mock.calls[0]![1].tasks.length).toBe(tasks.length - 1);
  });

  it("reads the materials of a repository that already has files, with the documents ticked", async () => {
    await boot({}, async (h) => {
      await h.openProject("/Users/me/side-project");
      for (const name of ["a", "b", "c"]) h.state.files.set(`src/${name}.ts`, name);
    });
    fireEvent.click(await screen.findByRole("button", { name: "用这个" }));
    const sources = within(await screen.findByRole("region", { name: "读取" }));
    expect(sources.getByRole("checkbox", { name: "文档" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    fireEvent.click(sources.getByRole("checkbox", { name: "提交记录" }));
    fireEvent.click(sources.getByRole("button", { name: "下一步" }));
    await waitFor(async () => {
      const request = (await host.readOnboarding(await root())).state!.requests[0]!;
      expect(request.options.inherit).not.toContain("git");
      expect(request.options.inherit).toContain("docs");
    });
  });

  /** An existing repository whose guide stands at 读材料. */
  async function bootExisting(conversations?: Awaited<ReturnType<MockHost["repoConversations"]>>) {
    await boot({}, async (h) => {
      await h.openProject("/Users/me/side-project");
      for (const name of ["a", "b", "c"]) h.state.files.set(`src/${name}.ts`, name);
      if (conversations) h.repoConversationList = conversations;
    });
    fireEvent.click(await screen.findByRole("button", { name: "用这个" }));
    return within(await screen.findByRole("region", { name: "读取" }));
  }

  it("titles the guide with the project's own name", async () => {
    await bootExisting();
    const name = (await host.project())!.name;
    expect(await screen.findByRole("heading", { name: `先读一遍 ${name}` })).toBeTruthy();
  });

  it("offers one row per CLI that kept conversations here, and sends the ticked ones", async () => {
    const sources = await bootExisting([
      { tool: "opencode", count: 2, lastAt: "2026-12-09T10:00:00.000Z" },
      { tool: "gemini", count: 1, lastAt: "2026-12-08T10:00:00.000Z" },
    ]);
    expect(sources.getByRole("checkbox", { name: /OpenCode 对话/ })).toBeTruthy();
    expect(sources.getByRole("checkbox", { name: /Gemini CLI 对话/ })).toBeTruthy();
    expect(sources.queryByRole("checkbox", { name: /Claude Code 对话/ })).toBeNull();
    fireEvent.click(sources.getByRole("checkbox", { name: /Gemini CLI 对话/ }));
    fireEvent.click(sources.getByRole("button", { name: "下一步" }));
    await waitFor(async () => {
      const inherit = (await host.readOnboarding(await root())).state!.requests[0]!.options.inherit;
      expect(inherit).toContain("opencode");
      expect(inherit).not.toContain("gemini");
    });
  }, 15_000);

  it("switches between reading the repository and stating a goal, keeping both answers", async () => {
    const sources = await bootExisting();
    // an existing repository recommends reading it, and says so
    expect(screen.getByText(/推荐先读仓库/)).toBeTruthy();
    fireEvent.click(sources.getByRole("checkbox", { name: "提交记录" }));
    click("先说目标", "radio");
    const box = await screen.findByRole("textbox", { name: "想做什么？" });
    fireEvent.change(box, { target: { value: "做一个相册首页" } });
    click("读仓库", "radio");
    const again = within(await screen.findByRole("region", { name: "读取" }));
    expect(again.getByRole("checkbox", { name: "提交记录" }).getAttribute("aria-checked")).toBe(
      "false",
    );
    click("先说目标", "radio");
    expect(
      ((await screen.findByRole("textbox", { name: "想做什么？" })) as HTMLTextAreaElement).value,
    ).toBe("做一个相册首页");
  });

  it("lets an empty repository start from reading it instead of from a goal", async () => {
    await boot();
    await openSuggestedProject();
    expect(await screen.findByRole("textbox", { name: "想做什么？" })).toBeTruthy();
    expect(screen.getByText(/推荐先说目标/)).toBeTruthy();
    click("读仓库", "radio");
    expect(await screen.findByRole("region", { name: "读取" })).toBeTruthy();
  });

  it("keeps the first conversation recoverable when the runtime rejects it", async () => {
    await boot();
    await openSuggestedProject();
    const real = host.agentsRuntime.propose.bind(host.agentsRuntime);
    vi.spyOn(host.agentsRuntime, "propose")
      .mockImplementationOnce((run) => {
        host.state.runs.set(run.id, {
          ...run,
          outcome: "failed",
          endedAt: new Date().toISOString(),
          summary: "runtime offline",
        });
        throw new Error("runtime offline");
      })
      .mockImplementation(real);
    await describeGoal("Check the docs");
    const retry = await screen.findByRole("button", { name: "重试" });
    await waitFor(() => expect((retry as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(retry);
    await waitFor(async () => {
      await host.settle();
      expect((await host.refreshOnboarding(await root())).state!.requests).toHaveLength(2);
    });
  });

  it("stops the exact run and keeps its terminal receipt", async () => {
    await boot();
    await openSuggestedProject();
    vi.spyOn(host.agentsRuntime, "propose").mockImplementation(() => undefined);
    await describeGoal("Check the docs");
    // the card's own stop button; the composer's icon-only stop shares the accessible name
    fireEvent.click(await screen.findByText("停止"));
    await screen.findByRole("button", { name: "重试" });
    const [request] = (await host.refreshOnboarding(await root())).state!.requests;
    expect(request!.execution?.outcome).toBe("stopped");
    expect((await host.runs()).find((run) => run.id === request!.runId)?.outcome).toBe("stopped");
  });

  it("answers only this run's question and leaves another run's alone", async () => {
    await boot();
    await openSuggestedProject();
    vi.spyOn(host.agentsRuntime, "propose").mockImplementation((run) => {
      const own = {
        id: "first-question",
        kind: "question" as const,
        runId: run.id,
        taskId: null,
        agentId: run.agentId,
        createdAt: run.startedAt,
        title: "Choose the first area",
        body: "A scoped question",
        options: ["Documentation", "Code"],
      };
      host.state.runs.set(run.id, { ...run, outcome: "waiting_human" });
      host.state.inbox.set(own.id, own);
      host.state.inbox.set("foreign", {
        ...own,
        id: "foreign",
        runId: "other-run",
        options: ["X"],
      });
      host.bus.emit("inbox");
      host.bus.emit("runs");
    });
    const resolve = vi.spyOn(host, "resolveInbox");
    await describeGoal("Check the docs");
    expect(screen.queryByRole("button", { name: "X" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Documentation" }));
    await waitFor(() => expect(resolve).toHaveBeenCalledWith("first-question", "Documentation"));
  });

  it("talks to the coordinator from the guide", async () => {
    await boot();
    await openSuggestedProject();
    const box = await screen.findByPlaceholderText(/说点什么/);
    fireEvent.change(box, { target: { value: "支持企业微信登录" } });
    fireEvent.click(screen.getByRole("button", { name: "发送" }));
    await waitFor(async () => {
      await host.settle();
      expect((await host.runs()).length).toBe(1);
    });
  });

  it("leaves with 退出引导 from any step and lands in the workbench", async () => {
    await boot();
    await openSuggestedProject();
    fireEvent.click(await screen.findByRole("button", { name: "退出引导" }));
    await screen.findByRole("complementary", { name: "项目导航" });
    expect((await host.readOnboarding(await root())).state!.flow.dismissed).toBe(true);
  });

  it("shows a placeholder, not the workbench, until the guide is finished", async () => {
    await boot();
    expect(await screen.findByRole("heading", { name: "先在左侧完成配置" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "项目导航" })).toBeNull();
    await openSuggestedProject();
    expect(screen.getByRole("heading", { name: "先在左侧完成配置" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "项目导航" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "退出引导" }));
    await screen.findByRole("complementary", { name: "项目导航" });
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "先在左侧完成配置" })).toBeNull(),
    );
  });

  it("keeps the same workbench alive when the guide folds away", async () => {
    await boot();
    await openSuggestedProject();
    const sidebar = await screen.findByRole("complementary", {
      name: "项目导航",
      hidden: true,
    });
    fireEvent.click(await screen.findByRole("button", { name: "退出引导" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "预览" })).toBeNull());
    // The guide column folds away over a short exit animation.
    await waitFor(() => expect(screen.queryByRole("list", { name: "步骤" })).toBeNull());
    expect(screen.getByRole("complementary", { name: "项目导航" })).toBe(sidebar);
  });

  it("leaves the guide without waiting for motion when the person prefers reduced motion", async () => {
    MotionGlobalConfig.skipAnimations = false;
    const original = window.matchMedia;
    window.matchMedia = (query: string) =>
      ({ ...original(query), matches: query.includes("reduce") }) as MediaQueryList;
    try {
      await boot();
      await openSuggestedProject();
      fireEvent.click(await screen.findByRole("button", { name: "退出引导" }));
      await waitFor(() => expect(screen.queryByRole("list", { name: "步骤" })).toBeNull());
      await screen.findByRole("complementary", { name: "项目导航" });
    } finally {
      window.matchMedia = original;
      MotionGlobalConfig.skipAnimations = true;
    }
  });

  it("falls back to the front desk step when the saved CLI is no longer usable", async () => {
    await boot({ frontDesk: { runtime: "codex", model: "", effort: "" } });
    await screen.findByRole("button", { name: "notes-app" });
    host.state.runtimes.set("codex", { ...host.state.runtimes.get("codex")!, status: "missing" });
    host.bus.emit("runtimes", ["codex"]);
    fireEvent.click(screen.getByRole("button", { name: "notes-app" }));
    await screen.findByRole("region", { name: "前台智能体" });
  });

  it("exposes an initial receipt save failure and retries", async () => {
    await boot({ frontDesk: { runtime: "claude", model: "", effort: "" } });
    vi.spyOn(host, "saveOnboarding").mockRejectedValueOnce(new Error("storage offline"));
    fireEvent.click(await screen.findByRole("button", { name: "打开仓库…" }));
    fireEvent.click(await screen.findByRole("button", { name: "重试读取" }));
    await stepBar();
    expect((await host.readOnboarding(await root())).state?.requests).toHaveLength(0);
  });
});
