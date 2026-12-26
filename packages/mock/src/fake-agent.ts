import type {
  HostText,
  InboxItem,
  OnboardingBootstrapIntent,
  ProposalItem,
  ProposalTask,
  RejectDelivery,
  Run,
  Task,
  TimelineEvent,
} from "@align/contracts";
import { hostText } from "@align/contracts";

import {
  buildSteps,
  hash,
  type ScriptedOutcome,
  type ScriptHost,
  type ToolCallScript,
} from "./fake-script.js";
import type { Scheduler } from "./scheduler.js";
import { type Bus, type MockState, nextId, now } from "./state.js";
import { type ScriptedText, scriptedText } from "./strings.js";
import { withStatus } from "./work-types.js";

export class FakeAgentRuntime {
  constructor(
    private readonly state: MockState,
    private readonly bus: Bus,
    private readonly clock: Scheduler,
    private readonly onRunEnded?: (run: Run) => void,
  ) {}

  /** Host-authored sentences (status, skipped documents) in the project's language. */
  get #text(): HostText {
    return hostText(this.state.project?.language);
  }

  /** The scripted agent's own lines in the project's language. */
  get #say(): ScriptedText {
    return scriptedText(this.state.project?.language);
  }

  /** What the step list in `fake-script.ts` is allowed to reach back into. */
  get #host(): ScriptHost {
    return {
      state: this.state,
      bus: this.bus,
      say: this.#say,
      text: this.#text,
      push: (runId, event) => this.#push(runId, event),
      tool: (runId, call) => this.#tool(runId, call),
      setOutcome: (runId, outcome, summary) => this.#setOutcome(runId, outcome, summary),
    };
  }

  /** An event the Host itself adds, such as the files a person attached. */
  record(runId: string, event: TimelineEvent): void {
    this.#push(runId, event);
  }

  #push(runId: string, event: TimelineEvent): void {
    const list = this.state.events.get(runId) ?? [];
    list.push(event);
    this.state.events.set(runId, list);
    const run = this.state.runs.get(runId);
    if (run) this.state.runs.set(runId, { ...run, lastActivity: event.at });
    this.bus.emitEvent(runId, event);
    this.bus.emit("runs", [runId]);
  }

  /**
   * One tool call as the timeline sees it (32 §10.4): announced under an id,
   * then closed under the same id with what it printed and how long it took.
   */
  #tool(runId: string, call: ToolCallScript): void {
    const { output, durationMs = 400, status = "ok", ...start } = call;
    this.#push(runId, { kind: "tool", at: now(), status: "running", ...start });
    this.#push(runId, {
      kind: "tool",
      at: now(),
      ...start,
      status,
      durationMs,
      ...(output === undefined ? {} : { output }),
    });
  }

  /** What a person decided about the Run's change, on the Run's own timeline. */
  decided(
    runId: string,
    decision: "merged" | "rejected",
    reason?: string,
    delivery?: RejectDelivery,
  ): void {
    this.#push(runId, {
      kind: "review",
      at: now(),
      decision,
      ...(reason ? { reason } : {}),
      ...(delivery ? { delivery } : {}),
    });
  }

  /** Run outcome plus the matching Task status; task Runs only. */
  #setOutcome(runId: string, outcome: ScriptedOutcome, summary?: string): void {
    const run = this.state.runs.get(runId);
    if (!run) return;
    const task = this.state.tasks.get(run.taskId);
    if (task) {
      const status =
        outcome === "running"
          ? "running"
          : outcome === "waiting_human"
            ? "waiting"
            : outcome === "done"
              ? "review"
              : "todo";
      this.state.tasks.set(task.id, { ...withStatus(task, status), updatedAt: now() });
      this.bus.emit("tasks", [task.id]);
      // The front desk saw the stop point and tells the person (36 §7): one
      // report per finished task, into 待处理, without a question attached.
      if (outcome === "done" && this.state.project?.coordinatorId) this.#report(task, run);
    }
    this.#setRunOutcome(runId, outcome, summary);
  }

  #report(task: Task, run: Run): void {
    const item: InboxItem = {
      id: nextId("report"),
      kind: "report",
      tone: "done",
      runId: run.id,
      taskId: task.id,
      agentId: this.state.project?.coordinatorId ?? null,
      createdAt: now(),
      title: this.#say.reportDone(task.title, run.changedFiles),
      body: this.#say.reportDone(task.title, run.changedFiles),
    };
    this.state.inbox.set(item.id, item);
    this.bus.emit("inbox", [item.id]);
  }

  /** Run outcome alone; chat Runs have no Task to keep in step. */
  #setRunOutcome(runId: string, outcome: ScriptedOutcome, summary?: string): void {
    const run = this.state.runs.get(runId);
    if (!run) return;
    const ended = outcome === "running" || outcome === "waiting_human" ? null : now();
    const updated: Run = {
      ...run,
      outcome,
      endedAt: ended,
      summary: summary ?? run.summary,
    };
    this.state.runs.set(runId, updated);
    const ev: TimelineEvent = summary
      ? { kind: "status", at: now(), outcome, summary }
      : { kind: "status", at: now(), outcome };
    this.#push(runId, ev);
    if (ended !== null) this.onRunEnded?.(updated);
  }

  /**
   * The whole life of one Run, as a list of steps. Each step schedules the
   * next; a question to the person parks the script until `resume` is called.
   */
  script(run: Run, task: Task, opts: { fromStep?: number; quick?: boolean } = {}): void {
    const { steps } = buildSteps(this.#host, run, task);
    const runStep = (i: number) => {
      const current = this.state.runs.get(run.id);
      if (!current || current.outcome === "stopped" || current.outcome === "failed") return;
      const step = steps[i];
      if (!step) return;
      const result = step();
      if (result === "park") {
        this.#parked.set(run.id, () => runStep(i + 1));
        return;
      }
      this.clock.after(opts.quick ? 1 : 1 + (hash(run.id + i) % 3), () => runStep(i + 1));
    };
    this.clock.after(1, () => runStep(opts.fromStep ?? 0));
  }

  /** Seed helper: a Run already parked on its question continues from the next step. */
  parkAfterQuestion(run: Run, task: Task): void {
    const { steps, questionIndex } = buildSteps(this.#host, run, task);
    const runStep = (i: number) => {
      const current = this.state.runs.get(run.id);
      if (!current || current.outcome === "stopped" || current.outcome === "failed") return;
      const step = steps[i];
      if (!step) return;
      step();
      this.clock.after(1 + (hash(run.id + i) % 3), () => runStep(i + 1));
    };
    this.#parked.set(run.id, () => runStep(questionIndex + 1));
  }

  readonly #parked = new Map<string, () => void>();

  /** Called when the human resolves an Inbox item that parked a Run. */
  resume(runId: string, item: InboxItem, answer: string): void {
    this.#push(runId, { kind: "inbox_resolved", at: now(), itemId: item.id, answer });
    const next = this.#parked.get(runId);
    this.#parked.delete(runId);
    // Only a parked Run wakes up; a finished proposal Run stays finished.
    if (this.state.runs.get(runId)?.outcome === "waiting_human") this.#setOutcome(runId, "running");
    if (next) this.clock.after(1, next);
  }

  /** Append a human message without waking the agent (e.g. on a finished Run). */
  note(runId: string, humanText: string): void {
    this.#push(runId, { kind: "message", at: now(), role: "human", text: humanText });
  }

  reply(runId: string, humanText: string, onTurn?: () => void): void {
    this.#push(runId, { kind: "message", at: now(), role: "human", text: humanText });
    onTurn?.();
    this.clock.after(2, () => {
      const current = this.state.runs.get(runId);
      if (!current) return;
      this.#push(runId, {
        kind: "message",
        at: now(),
        role: "agent",
        text: this.#say.reply(humanText.slice(0, 40)),
      });
    });
  }

  /**
   * One exchange on a task-less chat Run: the human speaks, the agent answers
   * two ticks later and the Run ends with `done`, like a real CLI turn.
   * Talking to a finished chat Run reopens it for the next exchange.
   * `onTurn` is what the Host itself writes for this turn (32 §8.2): it runs
   * while the turn is still open, so the Run's stream carries it.
   */
  chat(runId: string, humanText: string, onTurn?: () => void): void {
    const run = this.state.runs.get(runId);
    if (!run) throw new Error(`unknown run ${runId}`);
    if (run.outcome !== "running") this.#setRunOutcome(runId, "running");
    this.#push(runId, { kind: "message", at: now(), role: "human", text: humanText });
    onTurn?.();
    this.clock.after(2, () => {
      const current = this.state.runs.get(runId);
      if (!current || current.outcome === "stopped") return;
      const text = humanText.includes("ALIGN_SELECTION_ORGANIZE_V1")
        ? selectionOrganizingReply(humanText)
        : this.#say.chatReply(humanText.slice(0, 40));
      this.#push(runId, { kind: "message", at: now(), role: "agent", text });
      this.#setRunOutcome(runId, "done", text);
    });
  }

  /** A planning turn: reads the repo, then drops a tree proposal into the Inbox and finishes. */
  propose(run: Run, brief: string, intent: OnboardingBootstrapIntent = "project_plan"): void {
    this.#push(run.id, {
      kind: "message",
      at: now(),
      role: "human",
      text: brief || this.#text.events.proposalRequest,
    });
    this.clock.after(1, () =>
      this.#tool(run.id, {
        id: "read-readme",
        name: "Read",
        category: "read",
        input: { file_path: "README.md" },
        output: this.state.files.get("README.md")?.slice(0, 400) ?? "",
        durationMs: 140,
      }),
    );
    this.clock.after(3, () => {
      if (this.state.runs.get(run.id)?.outcome === "stopped") return;
      const item: ProposalItem = {
        id: nextId("inbox"),
        kind: "proposal",
        runId: run.id,
        taskId: null,
        agentId: run.agentId,
        createdAt: now(),
        title: this.#text.events.proposalTitle,
        body: brief || this.#text.events.proposalBody,
        proposal:
          intent === "first_work"
            ? this.#say.firstWork(
                [...this.state.areas.values()].find((area) => area.workType === "project")?.id ??
                  [...this.state.areas.keys()][0] ??
                  "first-work",
                nextId("t"),
                brief,
                this.state.areas.size === 0,
              )
            : this.state.project?.name === "storefront"
              ? storefrontProposal(
                  [...this.state.areas.values()].find((area) => area.workType === "project")?.id ??
                    null,
                )
              : this.#say.proposal(run.agentId, [nextId("t"), nextId("t")]),
      };
      // The agent answers through `plan_propose`, as the real Host's planning turn does,
      // then tells the person in plain words what it proposed.
      this.#tool(run.id, {
        id: "plan-propose",
        name: "plan_propose",
        category: "other",
        input: { areas: item.proposal.areas, tasks: item.proposal.tasks },
        output: JSON.stringify({ ok: true, inboxItemId: item.id }),
        durationMs: 120,
      });
      this.state.inbox.set(item.id, item);
      this.bus.emit("inbox", [item.id]);
      this.#push(run.id, { kind: "inbox", at: now(), item });
      this.#push(run.id, {
        kind: "message",
        at: now(),
        role: "agent",
        text: this.#say.proposalReply(item.proposal.areas.length, item.proposal.tasks.length),
      });
      this.#setRunOutcome(run.id, "done", this.#text.events.proposalInInbox);
    });
  }

  stop(runId: string): void {
    this.#parked.delete(runId);
    this.#setOutcome(runId, "stopped", this.#text.events.stoppedByUser);
  }
}

function selectionOrganizingReply(prompt: string): string {
  const line = prompt.split("\n").find((entry) => entry.startsWith("sources="));
  const sources = JSON.parse(line?.slice(8) ?? "[]") as {
    ref: { kind: string; id: string };
    revision: string;
    title: string;
    format: string;
    modelReceived?: boolean;
  }[];
  const textSources = sources.filter((source) => source.format !== "image");
  const citations = textSources.slice(0, 2).map(({ ref, revision }) => ({ ref, revision }));
  const firstSource = textSources[0] ?? sources[0];
  const first = {
    ref: firstSource?.ref,
    revision: firstSource?.revision,
    ...(firstSource?.format === "image" && !firstSource.modelReceived
      ? { humanReviewRequired: true }
      : {}),
  };
  return JSON.stringify({
    version: 1,
    facts:
      textSources.length || firstSource?.modelReceived
        ? [{ id: "fact-1", text: "选中的材料记录了当前工作背景。", citations: [first] }]
        : [],
    inferences: [{ id: "inference-1", text: "这些材料可能指向同一项改进。", citations: [first] }],
    questions: [{ id: "question-1", text: "需要人工确认范围与优先级。", citations: [first] }],
    suggestions: [
      {
        id: "suggestion-1",
        kind: "requirement",
        title: "整理选区形成的需求",
        text: "将已选材料作为固定依据，进一步明确可验收范围。",
        citations: citations.length ? citations : [first],
        matches: [],
      },
    ],
  });
}

/** What reading the demo "storefront" codebase turns up: four channels and the open work. */
function storefrontProposal(rootId: string | null): ProposalItem["proposal"] {
  const channel = (id: string, title: string, summary: string, paths: string[]) => ({
    id,
    title,
    parentId: rootId,
    owner: null,
    paths,
    summary,
    docs: [],
  });
  const task = (
    id: string,
    title: string,
    areaId: string,
    acceptance: string,
    more: Partial<ProposalTask> = {},
  ): ProposalTask => ({ id, title, areaId, parentId: null, acceptance, ...more });
  return {
    areas: [
      channel("web", "web", "店铺前台", ["apps/web/**"]),
      channel("catalog", "catalog", "商品与搜索", ["packages/catalog/**"]),
      channel("checkout", "checkout", "购物车与下单", ["packages/checkout/**"]),
      channel("payments", "payments", "支付", ["services/payments/**"]),
    ],
    tasks: [
      task("sf-gateway", "迁移到支付网关 v3", "payments", "沙盒环境完成一笔下单与退款", {
        source: { kind: "conversation", ref: "Codex 2026-11-28" },
      }),
      task("sf-cart", "两个标签页同时加购会丢商品", "checkout", "两个标签页同时加购，结果一致", {
        source: { kind: "todo", ref: "packages/checkout/cart.ts:88" },
      }),
      task("sf-paging", "移动端搜索分页错位", "catalog", "375px 宽度下分页可用", {
        source: { kind: "branch", ref: "fix/search-paging" },
      }),
      task("sf-e2e", "补齐结账的端到端测试", "checkout", "新增 3 条用例在 CI 通过", {
        dependsOn: ["sf-cart"],
      }),
    ],
  };
}
