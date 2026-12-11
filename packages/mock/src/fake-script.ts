import type {
  FileDiff,
  HostText,
  QuestionItem,
  Review,
  Run,
  RunOutcome,
  Task,
  TimelineEvent,
} from "@align/contracts";
import { areaChain, contextFilesFor } from "@align/contracts";

import { type Bus, type MockState, nextId, now } from "./state.js";
import type { ScriptedText } from "./strings.js";

/*
 * The life of one scripted Run as a list of steps, in the timeline vocabulary
 * of docs/product/32 §10.4: a turn opens, tools are announced and closed under
 * their own ids, an edit leaves a `diff`, the closing turn reports its usage.
 * It is the data the UI is designed against, so it carries what a real
 * provider carries — inputs, outputs, durations — and not just a path.
 */

type ToolEvent = Extract<TimelineEvent, { kind: "tool" }>;

/** One scripted call: what it was, what it printed, how long it pretended to take. */
export type ToolCallScript = Pick<ToolEvent, "id" | "name" | "category" | "input"> &
  Partial<Pick<ToolEvent, "output" | "durationMs" | "status">>;

/** The outcomes a scripted agent reaches itself; `interrupted` comes from a Host restart. */
export type ScriptedOutcome = Exclude<RunOutcome, "interrupted">;

/** What the step list needs from the runtime that owns it. */
export interface ScriptHost {
  readonly state: MockState;
  readonly bus: Bus;
  readonly say: ScriptedText;
  readonly text: HostText;
  push(runId: string, event: TimelineEvent): void;
  tool(runId: string, call: ToolCallScript): void;
  setOutcome(runId: string, outcome: ScriptedOutcome, summary?: string): void;
}

/** Deterministic pseudo-random choice so screenshots and tests are stable. */
export function hash(s: string): number {
  let h = 0;
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** Whether a scripted run should stop to ask the person a question. Stable per task. */
export function asksQuestion(task: Task): boolean {
  return hash(task.id) % 3 === 0 || /密码|\.env|secret/i.test(task.title);
}

export function pickEditTargets(state: MockState, task: Task): string[] {
  const area = state.areas.get(task.areaId);
  const globs = area?.paths ?? [];
  const base = globs[0]?.replace(/\/\*\*$/, "") ?? "src";
  const slug = task.id
    .replace(/^t-/, "")
    .replace(/[^a-z0-9-]+/gi, "-")
    .toLowerCase();
  return [`${base}/${slug}.ts`, `${base}/${slug}.test.ts`];
}

export function samplePatch(path: string, title: string): string {
  return [
    `--- a/${path}`,
    `+++ b/${path}`,
    "@@ -1,4 +1,9 @@",
    ` // ${title}`,
    "-export const placeholder = true;",
    "+export interface Options {",
    "+  readonly threshold: number;",
    "+}",
    "+",
    "+export function apply(options: Options): boolean {",
    "+  return options.threshold >= 3;",
    "+}",
  ].join("\n");
}

export function createReview(h: ScriptHost, run: Run, task: Task, files: string[]): void {
  const project = h.state.project;
  const diffs: FileDiff[] = files.map((path, i) => ({
    path,
    additions: 12 + ((hash(path) % 40) | 0),
    deletions: 2 + (hash(path + i) % 9),
    patch: samplePatch(path, task.title),
  }));
  const review: Review = {
    runId: run.id,
    taskId: task.id,
    files: diffs,
    checks: (project?.checks ?? []).map((command) => ({
      command,
      exitCode: 0,
      tail: `${command}\n\n✓ all passed`,
    })),
    decision: "pending",
    rejectReason: null,
    decidedAt: null,
  };
  h.state.reviews.set(run.id, review);
  h.bus.emit("reviews", [run.id]);
}

export interface Script {
  readonly steps: ReadonlyArray<() => void | "park">;
  /** Index of the step that asks the person a question; the seed resumes after it. */
  readonly questionIndex: number;
}

export function buildSteps(h: ScriptHost, run: Run, task: Task): Script {
  const areas = [...h.state.areas.values()];
  const areaFiles = contextFilesFor(areas, task.areaId).filter((f) => h.state.files.has(f));
  const missingDocs = areaChain(areas, task.areaId)
    .flatMap((a) => a.docs)
    .filter((d) => !h.state.files.has(d));
  const skipSteps: Array<() => void> = missingDocs.length
    ? [
        () =>
          h.push(run.id, {
            kind: "progress",
            at: now(),
            text: h.text.events.skippedDocs(missingDocs),
          }),
      ]
    : [];
  const editTargets = pickEditTargets(h.state, task);
  const turnId = `turn-${run.id}`;
  const questionIndex = 2 + areaFiles.length + skipSteps.length + 2;
  const steps: Array<() => void | "park"> = [
    () => h.push(run.id, { kind: "turn", at: now(), phase: "started", turnId }),
    () =>
      h.push(run.id, { kind: "message", at: now(), role: "agent", text: h.say.start(task.title) }),
    ...areaFiles.map(
      (f, i) => () =>
        h.tool(run.id, {
          id: `read-${i}`,
          name: "Read",
          category: "read",
          input: { file_path: f },
          output: h.state.files.get(f)?.slice(0, 400) ?? "",
          durationMs: 120,
        }),
    ),
    ...skipSteps,
    () => h.push(run.id, { kind: "reasoning", at: now(), text: h.say.understood }),
    () =>
      h.tool(run.id, {
        id: "read-target",
        name: "Read",
        category: "read",
        input: { file_path: editTargets[0] ?? "src/index.ts" },
        output: "export const placeholder = true;",
        durationMs: 90,
      }),
    () => {
      if (!asksQuestion(task)) return;
      const item: QuestionItem = {
        id: nextId("inbox"),
        kind: "question",
        runId: run.id,
        taskId: task.id,
        agentId: run.agentId,
        createdAt: now(),
        title: h.say.questionTitle(h.state.agents.get(run.agentId)?.name ?? "Agent"),
        body: h.say.questionBody,
        options: [...h.say.questionOptions],
      };
      h.state.inbox.set(item.id, item);
      h.bus.emit("inbox", [item.id]);
      h.push(run.id, { kind: "inbox", at: now(), item });
      h.setOutcome(run.id, "waiting_human");
      return "park";
    },
    ...editTargets.map((f, i) => () => {
      h.tool(run.id, {
        id: `edit-${i}`,
        name: "Edit",
        category: "edit",
        input: { file_path: f, old_string: "export const placeholder = true;" },
        output: "ok",
        durationMs: 950,
      });
      h.push(run.id, {
        kind: "diff",
        at: now(),
        path: f,
        additions: 7,
        deletions: 1,
        patch: samplePatch(f, task.title),
      });
      const r = h.state.runs.get(run.id);
      if (r) h.state.runs.set(run.id, { ...r, changedFiles: r.changedFiles + 1 });
      const ws = h.state.workspaces.get(run.workspaceId);
      if (ws) h.state.workspaces.set(ws.id, { ...ws, dirty: true });
      h.bus.emit("workspaces", [run.workspaceId]);
    }),
    () =>
      h.tool(run.id, {
        id: "check-typecheck",
        name: "Bash",
        category: "bash",
        input: { command: "pnpm typecheck" },
        output: "Found 0 errors.",
        durationMs: 4200,
      }),
    () =>
      h.tool(run.id, {
        id: "check-test",
        name: "Bash",
        category: "bash",
        input: { command: "pnpm test" },
        output: " Test Files  1 passed (1)\n      Tests  3 passed (3)",
        durationMs: 6800,
      }),
    () => {
      const summary = h.say.done(task.title, editTargets.length);
      h.push(run.id, { kind: "message", at: now(), role: "agent", text: summary });
      h.push(run.id, {
        kind: "usage",
        at: now(),
        inputTokens: 8_400 + (hash(run.id) % 900),
        outputTokens: 1_200 + (hash(task.id) % 400),
        costUsd: 0.042,
      });
      h.push(run.id, { kind: "turn", at: now(), phase: "stopped", turnId, stopReason: "end_turn" });
      createReview(h, run, task, editTargets);
      h.setOutcome(run.id, "done", summary);
    },
  ];
  return { steps, questionIndex };
}
