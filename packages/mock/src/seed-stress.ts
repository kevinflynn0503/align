import type {
  Agent,
  InboxItem,
  ProviderId,
  Run,
  Table,
  TableRow,
  Task,
  TimelineEvent,
  Workspace,
} from "@align/contracts";
import { normalizeRowValues } from "@align/contracts";

import type { MockState } from "./state.js";

/*
 * The layer `new MockHost({ stress: true })` puts on top of `seed.ts`: the same
 * project, with every list, cell and label pushed to the size a real repository
 * reaches. It exists so a person can look at a screen and see whether the
 * layout holds — long titles, deep trees, twenty-five sessions, two thousand
 * events — rather than at the tidy demo, where everything fits by luck.
 *
 * Nothing here runs unless `stress` is asked for, and nothing here replaces a
 * seeded object: the normal fixtures stay exactly as they were, so the tests
 * and screenshots of the demo project are unaffected.
 */

/** The sizes this seed guarantees. Tests read them; the numbers live once. */
export const STRESS = {
  /** Characters in the two long task titles. */
  titleShort: 60,
  titleLong: 140,
  acceptance: 600,
  /** Distinct task conversations the marathon Agent has had. */
  sessions: 25,
  /** Agents in the roster, archived included. */
  agents: 12,
  archivedAgents: 1,
  /** Deepest path segment count in the stress file tree, filename included. */
  treeDepth: 6,
  treeFiles: 60,
  fileNameLength: 70,
  coordinatorEvents: 300,
  inboxTitleLength: 120,
  recordRows: 40,
  recordCellLength: 300,
  timelineEvents: 2000,
  toolOutputBytes: 20 * 1024,
} as const;

export const stressIds = {
  /** The Agent whose card has to fold its session list. */
  marathonAgent: "sable",
  /** Task carrying the 140-character title. */
  longTitleTask: "t-stress-title-long",
  /** Task carrying the 60-character title and the 600-character acceptance. */
  longAcceptanceTask: "t-stress-title-short",
  /** Task whose single Run holds 2,000 events and a 20 KB tool output. */
  hugeRunTask: "t-stress-timeline",
  hugeRun: "run-stress-timeline",
} as const;

/**
 * The ids a batch really produces. `t-b4-orchestration-and-review` is the one
 * that wrapped onto two lines on the 工作树 screen (33 §5.4), so the id column
 * is measured against it: fixed width, mono, truncated, with the whole id in a
 * `title`.
 */
export const STRESS_LONG_IDS = [
  "t-b4-orchestration-and-review",
  "t-b5-e2e",
  "t-b6-runtime-env-and-project-setup",
] as const;

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const CLAUSES = [
  "把登录失败计数从内存迁到 Redis",
  "按 IP 与账号联合键限流",
  "第三次失败后要求图形验证码",
  "短信通道每个号码 60 秒一条",
  "过期的重置链接给出重新发送入口",
  "补齐单元测试与端到端用例",
  "在验收前跑一遍 typecheck",
  "深色模式冷启动首帧不许闪白",
  "窗口状态与侧栏折叠一起持久化",
  "大列表滚动时不要重排整页",
  "把探测结果缓存到下一次启动",
  "工作区清理只动已合并的分支",
];

/**
 * A natural-reading Chinese sentence of exactly `length` characters. `from`
 * picks where the clause list starts, so two fixtures of the same size do not
 * read as the same sentence.
 */
function sentence(length: number, from = 0): string {
  let out = "";
  for (let i = 0; out.length < length; i += 1)
    out += (out ? "，" : "") + CLAUSES[(from + i) % CLAUSES.length];
  return out.slice(0, length);
}

/** An ASCII identifier of exactly `length` characters, stable for a given index. */
function longName(index: number, length: number): string {
  const stem = `stress-${String(index).padStart(2, "0")}-a-deliberately-long-name-that-has-to-truncate-somewhere-sensible`;
  return stem.padEnd(length, "-and-then-some").slice(0, length);
}

/* ── agents ───────────────────────────────────────────────────────────── */

const EXTRA_AGENTS: readonly (readonly [string, string, ProviderId, string, string])[] = [
  ["sable", "Sable", "claude-code", "claude-opus-4.5", "claude"],
  ["orion", "Orion", "codex", "gpt-5.5-codex", "codex"],
  ["juniper", "Juniper", "opencode", "anthropic/claude-sonnet-4.5", "acp:opencode"],
  ["marlowe", "Marlowe", "codex", "gpt-6-astra", "codex"],
  ["peregrine", "Peregrine", "claude-code", "claude-haiku-4.5", "claude"],
  ["quillon", "Quillon", "opencode", "moonshot/kimi-k2", "acp:opencode"],
  ["rosalind", "Rosalind", "codex", "gpt-5.5", "codex"],
  ["thackeray", "Thackeray", "claude-code", "claude-sonnet-4.5", "claude"],
  ["winslow", "Winslow", "opencode", "openai/gpt-5.5", "acp:cursor"],
];

function extraAgents(): Agent[] {
  return EXTRA_AGENTS.map(([id, name, provider, model, runtime], i) => ({
    id,
    name,
    provider,
    runtime,
    model,
    instructions: sentence(120, i),
    isolation: "worktree" as const,
    effort: i % 3 === 0 ? "high" : "",
    // the last one is retired: the roster shows 11, settings can still find it
    archived: id === "winslow",
  }));
}

/* ── tasks ────────────────────────────────────────────────────────────── */

function stressTask(id: string, title: string, over: Partial<Task> = {}): Task {
  return {
    id,
    title,
    areaId: "auth",
    parentId: null,
    status: "todo",
    assignee: null,
    acceptance: "",
    createdAt: ago(900),
    updatedAt: ago(45),
    ...over,
  };
}

function stressTasks(): Task[] {
  const headline: Task[] = [
    stressTask(stressIds.longTitleTask, sentence(STRESS.titleLong), {
      areaId: "captcha",
      status: "todo",
      acceptance: sentence(240, 3),
    }),
    stressTask(stressIds.longAcceptanceTask, sentence(STRESS.titleShort, 5), {
      areaId: "auth",
      status: "review",
      acceptance: sentence(STRESS.acceptance, 1),
    }),
    stressTask(stressIds.hugeRunTask, sentence(72, 9), {
      areaId: "perf",
      status: "review",
      assignee: { kind: "agent", id: "orion" },
      acceptance: sentence(180, 7),
    }),
  ];
  // The batch ids a real project carries, on rows a person reads side by side.
  const longIds = STRESS_LONG_IDS.map((id, i) =>
    stressTask(id, sentence(34 + i * 18, i + 2), {
      areaId: ["shell", "perf", "auth"][i]!,
      status: (["todo", "review", "done"] as const)[i]!,
      assignee: { kind: "agent", id: ["bob", "orion", "ada"][i]! },
      updatedAt: ago(15 + i * 90),
    }),
  );
  // One task per session of the marathon Agent, so its card has 25 rows to fold.
  const sessions = Array.from({ length: STRESS.sessions }, (_, i) =>
    stressTask(`t-stress-s${String(i + 1).padStart(2, "0")}`, sentence(20 + ((i * 7) % 70), i), {
      areaId: ["auth", "captcha", "shell", "perf"][i % 4]!,
      status: i === 0 ? "waiting" : "done",
      assignee: { kind: "agent", id: stressIds.marathonAgent },
      updatedAt: ago(60 + i * 37),
    }),
  );
  return [...headline, ...longIds, ...sessions];
}

/* ── the marathon Agent's 25 sessions ─────────────────────────────────── */

function sessionRuns(): Run[] {
  return Array.from({ length: STRESS.sessions }, (_, i): Run => {
    const taskId = `t-stress-s${String(i + 1).padStart(2, "0")}`;
    const startedAt = ago(120 + i * 41);
    return {
      id: `run-stress-s${String(i + 1).padStart(2, "0")}`,
      taskId,
      agentId: stressIds.marathonAgent,
      workspaceId: "",
      model: "claude-opus-4.5",
      effort: "high",
      outcome: i === 0 ? "waiting_human" : "done",
      startedAt,
      endedAt: i === 0 ? null : ago(100 + i * 41),
      summary: i === 0 ? null : sentence(45, i + 2),
      changedFiles: (i % 5) + 1,
      lastActivity: ago(20 + i * 41),
    };
  });
}

/* ── the 2,000-event Run ──────────────────────────────────────────────── */

/** 20 KB of plausible build output; one line per 80 characters or so. */
function hugeToolOutput(): string {
  const lines: string[] = [];
  let size = 0;
  for (let i = 0; size < STRESS.toolOutputBytes; i += 1) {
    const line = `[${String(i).padStart(5, "0")}] packages/ui/src/${longName(i % 60, 48)}.tsx — checked, 0 problems`;
    lines.push(line);
    size += line.length + 1;
  }
  return lines.join("\n");
}

function hugeRunEvents(): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  const at = (i: number) => ago(600 - Math.floor((i / STRESS.timelineEvents) * 540));
  out.push({ kind: "turn", at: at(0), phase: "started", turnId: "turn-stress-1" });
  out.push({
    kind: "message",
    at: at(0),
    role: "agent",
    text: `开始处理。${sentence(90, 2)}`,
  });
  const big = hugeToolOutput();
  while (out.length < STRESS.timelineEvents - 3) {
    const i = out.length;
    // one 20 KB output, once, so the tool card has something real to clamp
    const output = i === 200 ? big : `第 ${i} 步：${sentence(60, i)}\n${longName(i % 60, 70)}\nok`;
    const id = `stress-tool-${i}`;
    const path = `packages/ui/src/${longName(i % 60, STRESS.fileNameLength - 4)}.tsx`;
    out.push({
      kind: "tool",
      at: at(i),
      id,
      name: i % 3 === 0 ? "Bash" : i % 3 === 1 ? "Read" : "Edit",
      category: i % 3 === 0 ? "bash" : i % 3 === 1 ? "read" : "edit",
      input:
        i % 3 === 0 ? { command: `pnpm --filter @align/ui test ${path}` } : { file_path: path },
      status: "running",
    });
    if (out.length >= STRESS.timelineEvents - 3) break;
    out.push({
      kind: "tool",
      at: at(i),
      id,
      name: i % 3 === 0 ? "Bash" : i % 3 === 1 ? "Read" : "Edit",
      category: i % 3 === 0 ? "bash" : i % 3 === 1 ? "read" : "edit",
      input:
        i % 3 === 0 ? { command: `pnpm --filter @align/ui test ${path}` } : { file_path: path },
      status: "ok",
      output,
      durationMs: 120 + (i % 40) * 31,
    });
  }
  const summary = sentence(120, 4);
  out.push({ kind: "message", at: at(STRESS.timelineEvents), role: "agent", text: summary });
  out.push({
    kind: "turn",
    at: at(STRESS.timelineEvents),
    phase: "stopped",
    turnId: "turn-stress-1",
    stopReason: "end_turn",
  });
  out.push({ kind: "status", at: at(STRESS.timelineEvents), outcome: "done", summary });
  return out;
}

function hugeRun(): Run {
  return {
    id: stressIds.hugeRun,
    taskId: stressIds.hugeRunTask,
    agentId: "orion",
    workspaceId: "ws-stress-timeline",
    model: "gpt-6-astra-preview-2026-08-31",
    effort: "xhigh",
    outcome: "done",
    startedAt: ago(600),
    endedAt: ago(60),
    summary: sentence(120, 4),
    changedFiles: 37,
    lastActivity: ago(60),
  };
}

/* ── the coordinator's 300-event conversation ─────────────────────────── */

/** 20 past turns of the coordinator, 15 events each: the 历史 rail has to scroll. */
function coordinatorRuns(coordinatorId: string): {
  runs: Run[];
  events: Map<string, TimelineEvent[]>;
} {
  const runs: Run[] = [];
  const events = new Map<string, TimelineEvent[]>();
  const turns = 20;
  const perTurn = STRESS.coordinatorEvents / turns;
  for (let n = 0; n < turns; n += 1) {
    const id = `run-stress-chat-${String(n + 1).padStart(2, "0")}`;
    const startedAt = ago(2000 - n * 90);
    runs.push({
      id,
      taskId: "",
      agentId: coordinatorId,
      workspaceId: "",
      model: "claude-sonnet-4.5",
      effort: "",
      outcome: "done",
      startedAt,
      endedAt: ago(1990 - n * 90),
      summary: sentence(40, n),
      changedFiles: 0,
      lastActivity: ago(1990 - n * 90),
    });
    const list: TimelineEvent[] = [];
    for (let i = 0; i < perTurn; i += 1) {
      const at = ago(2000 - n * 90 - i);
      if (i === 0)
        list.push({ kind: "message", at, role: "human", text: sentence(70 + ((n * 13) % 90), n) });
      else if (i % 5 === 0)
        list.push({
          kind: "message",
          at,
          role: "system",
          text: `写入 .work/nodes.yaml · ${sentence(50, n + i)}`,
        });
      else
        list.push({
          kind: "message",
          at,
          role: "agent",
          text: sentence(60 + ((i * 29) % 160), n + i),
        });
    }
    events.set(id, list);
  }
  return { runs, events };
}

/* ── files ────────────────────────────────────────────────────────────── */

/** A `docs/` subtree six levels deep holding 60 files with 70-character names. */
function stressFiles(): Map<string, string> {
  const files = new Map<string, string>();
  const dirs = [
    "docs",
    "docs/stress-a-directory-name-that-is-itself-quite-long",
    "docs/stress-a-directory-name-that-is-itself-quite-long/second-level-directory",
    "docs/stress-a-directory-name-that-is-itself-quite-long/second-level-directory/third-level",
    "docs/stress-a-directory-name-that-is-itself-quite-long/second-level-directory/third-level/fourth-level",
    "docs/stress-a-directory-name-that-is-itself-quite-long/second-level-directory/third-level/fourth-level/fifth-level",
  ];
  const perLevel = STRESS.treeFiles / (STRESS.treeDepth - 1);
  let index = 0;
  // levels 2…6: a file directly under `docs` is two segments deep, the deepest is six
  for (let level = 1; level < STRESS.treeDepth; level += 1) {
    for (let i = 0; i < perLevel; i += 1, index += 1) {
      const name = `${longName(index, STRESS.fileNameLength - 3)}.ts`;
      files.set(
        `${dirs[level - 1]}/${name}`,
        `// ${sentence(80, index)}\nexport const stress${index} = ${index};\n`,
      );
    }
  }
  files.set("docs/stress-markdown-with-very-long-lines-and-a-wide-table.md", stressMarkdown());
  files.set("docs/stress-config-with-very-long-values.yaml", stressYaml());
  return files;
}

function stressMarkdown(): string {
  const row = (i: number) =>
    `| ${longName(i, 46)} | ${sentence(70, i)} | ${i * 137} | ${longName(i + 30, 30)} |`;
  return [
    `# ${sentence(90, 6)}`,
    "",
    sentence(420, 2),
    "",
    `\`${longName(1, 160)}\` 是这个模块唯一的入口，路径见 \`packages/ui/src/${longName(2, 90)}.tsx\`。`,
    "",
    "| 名称 | 说明 | 次数 | 负责人 |",
    "| --- | --- | --- | --- |",
    ...Array.from({ length: 14 }, (_, i) => row(i)),
    "",
    "```ts",
    `export const ${longName(3, 60)} = ${JSON.stringify({ path: longName(4, 120) })};`,
    "```",
    "",
    `> ${sentence(260, 8)}`,
    "",
    ...Array.from({ length: 12 }, (_, i) => `- ${sentence(60 + i * 12, i + 3)}`),
  ].join("\n");
}

function stressYaml(): string {
  const lines = [
    "name: align-stress-fixture-with-a-name-long-enough-to-wrap-a-header",
    "repo: .",
    "checks:",
    ...Array.from({ length: 8 }, (_, i) => `  - pnpm --filter @align/ui ${longName(i, 60)}`),
    "setup:",
    ...Array.from({ length: 6 }, (_, i) => `  - ${longName(i + 8, 96)}`),
    "notes:",
    ...Array.from({ length: 10 }, (_, i) => `  ${longName(i, 40)}: ${sentence(120, i)}`),
  ];
  return `${lines.join("\n")}\n`;
}

/* ── records, inbox, workspaces ───────────────────────────────────────── */

/** 需求 grown to 40 rows, one of them carrying a 300-character description. */
function stressTable(table: Table): Table {
  const extra: TableRow[] = [];
  for (let i = table.rows.length; i < STRESS.recordRows; i += 1) {
    const n = i + 1;
    extra.push({
      id: `R-${n}`,
      values: normalizeRowValues(table.columns, {
        title: sentence(24 + ((i * 11) % 80), i),
        status: (["todo", "running", "waiting", "review", "done"] as const)[i % 5]!,
        area: ["auth", "captcha", "shell", "perf"][i % 4]!,
        assignee: i % 3 === 0 ? `agent:${stressIds.marathonAgent}` : "",
        // exactly one cell is enormous: the grid must not let it set the row height
        desc:
          i === 6 ? sentence(STRESS.recordCellLength, 4) : sentence(60 + ((i * 17) % 120), i + 1),
        source: ["销售", "产品", "内部", "用户反馈"][i % 4]!,
        priority: ["高", "中", "低"][i % 3]!,
      }),
      updatedAt: ago(30 + i * 53),
    });
  }
  return { ...table, rows: [...table.rows, ...extra] };
}

function stressInbox(): InboxItem[] {
  return [
    {
      id: "inbox-stress-open-question",
      kind: "question",
      runId: "run-stress-s01",
      taskId: "t-stress-s01",
      agentId: stressIds.marathonAgent,
      createdAt: ago(6),
      title: sentence(STRESS.inboxTitleLength, 2),
      body: sentence(320, 5),
      options: [],
    },
    {
      id: "inbox-stress-question",
      kind: "question",
      runId: stressIds.hugeRun,
      taskId: stressIds.hugeRunTask,
      agentId: "orion",
      createdAt: ago(14),
      title: sentence(STRESS.inboxTitleLength, 7),
      body: sentence(280, 9),
      options: [sentence(46, 1), sentence(72, 4), sentence(110, 10)],
    },
  ];
}

function stressWorkspaces(): Workspace[] {
  const long = (i: number) => longName(i, 64);
  return [
    {
      id: "ws-stress-timeline",
      kind: "worktree",
      path: `.align-worktrees/${long(1)}`,
      branch: `agent/${long(2)}`,
      baseCommit: "a1b2c3d",
      dirty: true,
      taskId: stressIds.hugeRunTask,
    },
    {
      id: "ws-stress-idle",
      kind: "worktree",
      path: `.align-worktrees/${long(3)}`,
      branch: `agent/${long(4)}`,
      baseCommit: "e5f6a7b",
      dirty: false,
      taskId: "t-stress-s02",
    },
  ];
}

/* ── entry point ──────────────────────────────────────────────────────── */

/** Layers the stress fixtures on a state that `seed()` and `seedRuns()` already filled. */
export function seedStress(state: MockState): void {
  for (const a of extraAgents()) state.agents.set(a.id, a);
  for (const t of stressTasks()) state.tasks.set(t.id, t);
  for (const r of sessionRuns()) state.runs.set(r.id, r);
  for (const w of stressWorkspaces()) state.workspaces.set(w.id, w);

  const big = hugeRun();
  state.runs.set(big.id, big);
  state.events.set(big.id, hugeRunEvents());

  const coordinatorId = state.project?.coordinatorId ?? "ada";
  const chat = coordinatorRuns(coordinatorId);
  for (const r of chat.runs) state.runs.set(r.id, r);
  for (const [id, list] of chat.events) state.events.set(id, list);

  for (const [path, content] of stressFiles()) state.files.set(path, content);

  const requirements = state.tables.get("requirements");
  if (requirements) state.tables.set(requirements.id, stressTable(requirements));

  for (const item of stressInbox()) state.inbox.set(item.id, item);
}
