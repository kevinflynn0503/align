import type { QuestionItem, Review, Run, TimelineEvent, Workspace } from "@align/contracts";

import type { FakeAgentRuntime } from "./fake-agent.js";
import type { MockState } from "./state.js";

const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

/** Both halves of one seeded call, so the drawer collapses them like a live one. */
function call(
  id: string,
  at: string,
  name: string,
  category: "bash" | "read" | "edit",
  input: unknown,
  output: string,
  durationMs: number,
  status: "ok" | "error" = "ok",
): TimelineEvent[] {
  return [
    { kind: "tool", at, id, name, category, input, status: "running" },
    { kind: "tool", at, id, name, category, input, status, output, durationMs },
  ];
}

const read = (id: string, at: string, path: string, output: string, ms: number) =>
  call(id, at, "Read", "read", { file_path: path }, output, ms);

const bash = (
  id: string,
  at: string,
  command: string,
  output: string,
  ms: number,
  status: "ok" | "error" = "ok",
) => call(id, at, "Bash", "bash", { command }, output, ms, status);

function ws(id: string, taskId: string, dirty: boolean): Workspace {
  return {
    id,
    kind: "worktree",
    path: `.align-worktrees/${taskId.replace(/^t-/, "")}`,
    branch: `agent/${taskId.replace(/^t-/, "")}`,
    baseCommit: "a1b2c3d",
    dirty,
    taskId,
  };
}

/**
 * Mid-flight runtime facts matching seed.ts: Bob is running the captcha task
 * (explicitly assigned across areas), Cy is parked on a question, Bob has an
 * earlier run in review, an older run of Bob's was merged, and Ada is idle.
 */
export function seedRuns(state: MockState, runtime: FakeAgentRuntime): void {
  // Waiting on an answer (Cy, 改密码流程超时). Parked; resumes when answered.
  const waitingWs = ws("ws-pwd", "t-pwd-timeout", false);
  state.workspaces.set(waitingWs.id, waitingWs);
  const waiting: Run = {
    id: "run-pwd",
    taskId: "t-pwd-timeout",
    channelId: "auth",
    agentId: "cy",
    workspaceId: waitingWs.id,
    model: "kimi-k2",
    effort: "",
    outcome: "waiting_human",
    startedAt: ago(25),
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: ago(9),
  };
  const question: QuestionItem = {
    id: "inbox-pwd-env",
    kind: "question",
    runId: waiting.id,
    taskId: waiting.taskId,
    agentId: "cy",
    createdAt: ago(9),
    title: "过期测试的 RESET_LINK_TTL 从哪里读？",
    body: "过期测试需要 RESET_LINK_TTL=900。写进本地 .env，还是直接用代码里的常量？",
    options: ["写进本地 .env", "用代码里的常量"],
  };
  state.runs.set(waiting.id, waiting);
  state.inbox.set(question.id, question);
  state.events.set(waiting.id, [
    { kind: "turn", at: ago(25), phase: "started", turnId: "turn-run-pwd" },
    {
      kind: "message",
      at: ago(25),
      role: "agent",
      text: "开始处理「改密码流程超时」。先读节点上下文。",
    },
    ...read("r1", ago(24), ".work/modules/auth.md", "# 认证\n\n登录、注册、改密码。", 120),
    ...read("r2", ago(24), ".work/decisions/auth.md", "- 重置链接 15 分钟过期\n- 单次使用", 140),
    { kind: "reasoning", at: ago(20), text: "decisions 已写明 15 分钟过期，按此实现。" },
    ...read("r3", ago(12), "apps/api/src/auth/reset.ts", "export const RESET_LINK_TTL = 900;", 210),
    { kind: "inbox", at: ago(9), item: question },
    { kind: "status", at: ago(9), outcome: "waiting_human" },
  ]);
  // Park at the step right after the question so resolveInbox continues the script.
  runtime.parkAfterQuestion(waiting, state.tasks.get(waiting.taskId)!);

  // In review (Bob, 侧栏折叠状态持久化).
  const reviewWs = ws("ws-sidebar", "t-sidebar-persist", true);
  state.workspaces.set(reviewWs.id, reviewWs);
  const reviewed: Run = {
    id: "run-sidebar",
    taskId: "t-sidebar-persist",
    channelId: "shell",
    agentId: "bob",
    workspaceId: reviewWs.id,
    model: "gpt-5",
    effort: "high",
    outcome: "done",
    startedAt: ago(90),
    endedAt: ago(41),
    summary: "已完成「侧栏折叠状态持久化」：2 个文件改动，typecheck 与 test 通过。",
    changedFiles: 2,
    lastActivity: ago(41),
  };
  state.runs.set(reviewed.id, reviewed);
  const STATE_FILE = "apps/desktop/src/main/window-state.ts";
  const edit = (id: string, at: string, path: string, additions: number, deletions: number) =>
    [
      ...call(id, at, "Edit", "edit", { file_path: path }, "ok", 1100),
      {
        kind: "diff",
        at,
        path,
        additions,
        deletions,
        patch: [
          `--- a/${path}`,
          `+++ b/${path}`,
          "@@ -3,6 +3,8 @@",
          " export interface WindowState {",
          "   bounds: Rectangle;",
          "+  sidebarCollapsed: boolean;",
          " }",
        ].join("\n"),
      } satisfies TimelineEvent,
    ] satisfies TimelineEvent[];
  state.events.set(reviewed.id, [
    { kind: "turn", at: ago(90), phase: "started", turnId: "turn-run-sidebar-1" },
    { kind: "message", at: ago(90), role: "agent", text: "开始处理「侧栏折叠状态持久化」。" },
    ...read(
      "s1",
      ago(88),
      ".work/modules/shell.md",
      "# 桌面外壳\n\n窗口状态存在 userData/window-state.json。",
      160,
    ),
    {
      // long enough to fold behind the 思考 line in the conversation
      kind: "reasoning",
      at: ago(85),
      text: "README 约定窗口状态存 userData/window-state.json，所以折叠状态也放进同一个文件，而不是另开一份。首帧由主进程决定，因此读取必须在创建窗口之前同步完成；这里沿用现有的 restore() 读法，只加一个字段和默认值，避免迁移旧文件。",
    },
    ...edit("s2", ago(70), STATE_FILE, 31, 4),
    ...edit("s3", ago(60), "apps/desktop/src/main/window-state.test.ts", 18, 0),
    ...bash(
      "s4",
      ago(50),
      "pnpm typecheck",
      [
        `${STATE_FILE}(12,3): error TS2322: Type 'string' is not assignable to type 'boolean'.`,
        "Found 1 error.",
      ].join("\n"),
      5200,
      "error",
    ),
    ...edit("s5", ago(47), STATE_FILE, 2, 2),
    ...bash("s6", ago(45), "pnpm typecheck", "Found 0 errors.", 4900),
    ...bash(
      "s7",
      ago(42),
      "pnpm test",
      " Test Files  1 passed (1)\n      Tests  3 passed (3)",
      8100,
    ),
    {
      kind: "message",
      at: ago(41.5),
      role: "agent",
      text: "沿用了 t-window-bounds 的 window-state 文件；入口在 apps/desktop/src/main/index.ts。",
    },
    { kind: "message", at: ago(41), role: "agent", text: reviewed.summary! },
    { kind: "usage", at: ago(41), inputTokens: 24_180, outputTokens: 3_410, costUsd: 0.086 },
    {
      kind: "turn",
      at: ago(41),
      phase: "stopped",
      turnId: "turn-run-sidebar-1",
      stopReason: "end_turn",
    },
    { kind: "status", at: ago(41), outcome: "done", summary: reviewed.summary! },
  ]);
  const review: Review = {
    runId: reviewed.id,
    taskId: reviewed.taskId,
    files: [
      {
        path: "apps/desktop/src/main/window-state.ts",
        additions: 31,
        deletions: 4,
        patch: [
          "--- a/apps/desktop/src/main/window-state.ts",
          "+++ b/apps/desktop/src/main/window-state.ts",
          "@@ -3,6 +3,14 @@",
          " export interface WindowState {",
          "   bounds: Rectangle;",
          "+  sidebarCollapsed: boolean;",
          " }",
          " ",
          "-export const defaultState = { bounds: DEFAULT_BOUNDS };",
          "+export const defaultState: WindowState = {",
          "+  bounds: DEFAULT_BOUNDS,",
          "+  sidebarCollapsed: false,",
          "+};",
        ].join("\n"),
      },
      {
        path: "apps/desktop/src/main/window-state.test.ts",
        additions: 18,
        deletions: 0,
        patch: [
          "--- a/apps/desktop/src/main/window-state.test.ts",
          "+++ b/apps/desktop/src/main/window-state.test.ts",
          "@@ -0,0 +1,18 @@",
          '+import { describe, expect, it } from "vitest";',
          '+import { defaultState, restore } from "./window-state.js";',
          "+",
          '+describe("window state", () => {',
          '+  it("round-trips sidebarCollapsed", () => {',
          "+    expect(restore({ ...defaultState, sidebarCollapsed: true }).sidebarCollapsed).toBe(true);",
          "+  });",
          "+});",
        ].join("\n"),
      },
    ],
    checks: [
      { command: "pnpm typecheck", exitCode: 0, tail: "pnpm typecheck\n\n✓ 12 projects" },
      {
        command: "pnpm test",
        exitCode: 0,
        tail: "pnpm test\n\n Test Files  1 passed (1)\n      Tests  3 passed (3)",
      },
    ],
    decision: "pending",
    rejectReason: null,
    decidedAt: null,
    verdicts: [
      {
        verdict: "pass",
        summary: "跑了 pnpm typecheck 与 pnpm test，都通过；对照验收，折叠状态重启后能恢复。",
        findings: [
          {
            severity: "minor",
            text: "restore 对损坏的状态文件没有测试，建议补一条。",
          },
        ],
        agentId: "ada",
        runId: "run-sidebar-review",
        at: "2026-09-12T00:00:00.000Z",
      },
    ],
  };
  state.reviews.set(review.runId, review);

  // Merged earlier (Bob, 记住窗口位置与大小).
  const merged: Run = {
    id: "run-bounds",
    taskId: "t-window-bounds",
    channelId: "shell",
    agentId: "bob",
    workspaceId: "",
    // An earlier turn the person ran with a one-off override: the Agent itself says gpt-5 · high.
    model: "gpt-5-mini",
    effort: "medium",
    outcome: "done",
    startedAt: ago(300),
    endedAt: ago(200),
    summary: "已完成「记住窗口位置与大小」。",
    changedFiles: 1,
    lastActivity: ago(120),
  };
  state.runs.set(merged.id, merged);
  state.events.set(merged.id, [
    { kind: "status", at: ago(200), outcome: "done", summary: merged.summary! },
    { kind: "review", at: ago(120), decision: "merged" },
  ] satisfies TimelineEvent[]);
  state.reviews.set(merged.id, {
    runId: merged.id,
    taskId: merged.taskId,
    files: [],
    checks: [],
    decision: "merged",
    rejectReason: null,
    decidedAt: ago(120),
  });

  // Running right now (Ada, 加图形验证码): a live scripted run.
  const runningWs = ws("ws-captcha", "t-captcha-img", false);
  state.workspaces.set(runningWs.id, runningWs);
  const running: Run = {
    id: "run-captcha",
    taskId: "t-captcha-img",
    channelId: "auth",
    agentId: "bob",
    workspaceId: runningWs.id,
    model: "gpt-5",
    effort: "high",
    outcome: "running",
    startedAt: ago(2),
    endedAt: null,
    summary: null,
    changedFiles: 0,
    lastActivity: ago(2),
  };
  state.runs.set(running.id, running);
  state.events.set(running.id, []);
  runtime.script(running, state.tasks.get(running.taskId)!);
}
