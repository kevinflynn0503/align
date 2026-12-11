import type {
  AgentRole,
  RuntimeKind,
  RuntimeStatus,
  TaskStatus,
  WorkAssignee,
} from "@align/contracts";

export type { AgentRole, RuntimeKind, RuntimeStatus, TaskStatus };

/*
 * View model the screens render. Everything here is derived from the Host's
 * objects (`@align/contracts`) in `host/vm.ts`; shared literal unions are
 * re-exported directly from `@align/contracts` so they cannot drift.
 */

export type Provider = "codex" | "claude" | "opencode";

export interface Agent {
  description?: string;
  avatar?: import("@align/contracts").AgentAvatarConfig | null;
  envRefs?: Readonly<Record<string, string>>;
  id: string;
  name: string;
  /** Compatibility word only; `runtime` is what actually drives the Agent (32 §6.1). */
  provider: Provider;
  /** Display name of the actual runtime from the catalog, independent of compatibility provider. */
  providerName: string;
  /** `claude` | `codex` | `antigravity` | `acp:<key>` | `oneshot:<key>`; derived from `provider` for older files. */
  runtime: string;
  role: AgentRole;
  /** Repo-relative Skill directories to materialise for this Agent. */
  mcp?: import("@align/contracts").AgentMcpConfig;
  disabledRuntimeSkills: readonly import("@align/contracts").NativeSkillRef[];
  skills: string[];
  model: string;
  /** Soft avatar colour pair (bg, fg). */
  tone: [string, string];
  /** Node ids this agent owns directly. */
  owns: string[];
  archived: boolean;
  isolation: "worktree" | "shared";
  instructions: string;
  /** Reasoning effort in the runtime's own words; "" = the runtime's default. */
  effort: string;
  /** Runtime-native execution tier scoped to `model` (e.g. Codex Speed); "" = default. */
  serviceTier?: string;
  /** Maximum concurrent task Runs allowed for this Agent Profile. */
  maxConcurrent?: number;
}

/** One CLI of the catalog as the settings page and the Agent editor see it (32 §5.3). */
export interface Runtime {
  supportsImages?: boolean;
  id: string;
  key: string;
  name: string;
  kind: RuntimeKind;
  status: RuntimeStatus;
  binary?: string;
  version?: string;
  message?: string;
  models: string[];
  modelCatalog?: import("@align/contracts").RuntimeModelOption[];
  unavailableModels?: import("@align/contracts").RuntimeUnavailableModel[];
  efforts: string[];
  /** Relative time of the probe these fields come from. */
  probed?: string;
  /** ISO timestamp of the probe these fields come from. */
  probedAt?: string;
  binaryOverride?: string;
  readonly env?: Readonly<Record<string, string>>;
}

export const RUNTIME_STATUS: { [K in RuntimeStatus]: { label: string; tone: Tone } } = {
  ready: { label: "可用", tone: "green" },
  missing: { label: "未安装", tone: "grey" },
  unauthenticated: { label: "未登录", tone: "amber" },
  outdated: { label: "版本过旧", tone: "amber" },
  error: { label: "出错", tone: "red" },
  unprobed: { label: "未探测", tone: "grey" },
};

export const ROLE_WORD: { [K in AgentRole]: string } = {
  worker: "执行者",
  coordinator: "总负责",
  reviewer: "审查者",
};

/** `TaskStatus` is imported and re-exported from `@align/contracts` above. */

export interface WorkType {
  id: string;
  label: string;
  role: string;
  states: readonly string[];
  stateLabels: Readonly<Record<string, string>>;
  children: readonly string[];
}

export interface WorkFields {
  workType?: string;
  workState?: string;
  ownerLabel?: string;
  dependsOn?: readonly string[];
  dependencies?: readonly { id: string; title: string; state: string; fulfilled: boolean }[];
}

export interface TreeNode extends WorkFields {
  id: string;
  title: string;
  parent: string | null;
  owner: WorkAssignee | null;
  summary: string;
  acceptance?: string;
  result?: { summary: string; checks: { name: string; status: string }[] };
  /** Informational path; context files come from registered docs. */
  dir: string;
  paths: string[];
  /** Repository documents a person registered onto this node, in order. */
  docs: string[];
  /** Persisted channel execution switches. */
  policy?: import("@align/contracts").ChannelExecutionPolicy;
}

export interface Task extends WorkFields {
  id: string;
  title: string;
  node: string;
  /** Parent task id, when this is a subtask. */
  parent: string | null;
  status: TaskStatus;
  assignee: WorkAssignee | null;
  /** Agent's latest closing summary, or the acceptance text when there is none yet. */
  summary: string;
  acceptance: string;
  result?: TreeNode["result"];
  goal?: string;
  updated: string;
  /** Epoch millis of the last activity, for sorting and time filters. */
  updatedAtMs: number;
  created: string;
  creator?: string;
  branch?: string;
  changed?: number;
  /** Why the task is waiting on you, or that the last run failed. */
  note?: string;
  /** Latest Run id, when any. */
  runId?: string;
  runLive?: boolean;
  /** What the latest run actually ran with. */
  runModel?: string;
  runEffort?: string;
  /** The record this task was born from, when a table row links to it (33 §7 C3). */
  fromRecord?: { table: string; title: string; id: string };
  /** The latest run was cut short by a Host restart and can be resumed (32 §11.4). */
  /** Its last Run did not finish (stopped, interrupted or failed) and can be continued. */
  interrupted: boolean;
  /** Who worked on it last and how that ended, while it is unfinished. */
  lastWork?: { agentId: string; outcome: "stopped" | "interrupted" | "failed"; at: string };
}

/** One row of a record table (需求 / 缺陷 …). Standard columns are lifted out; the rest stay in `values`. */
export interface Item {
  id: string;
  table: string;
  title: string;
  node: string;
  status: string;
  desc: string;
  assignee: string | null;
  task: string | null;
  updated: string;
  values: { [key: string]: string };
}

export type ItemColumnType = "text" | "select" | "status" | "agent" | "area" | "date" | "task";
export interface ItemTable {
  id: string;
  title: string;
  columns: {
    key: string;
    label: string;
    type: ItemColumnType;
    options?: string[];
    optionLabels?: Record<string, string>;
    readOnly?: boolean;
  }[];
  rows: Item[];
}

/** One past conversation with the coordinator, for the 历史 list (32 §12.1). */
export interface CoordinatorRun {
  id: string;
  /** When it started, as a person reads it. */
  at: string;
  /** First thing the person said in it, or the coordinator's own summary. */
  title: string;
  live: boolean;
  /** The run is paused for an approval or answer, so it is not actively processing. */
  waiting?: boolean;
}

/**
 * Coordinator conversation: what a person asked, what it answered, what it
 * wrote, and — on a first run — the plan it proposed. `runId` says which turn
 * of the history an entry belongs to.
 */
/**
 * Every event carries a `key` that survives the list being cleared and
 * re-streamed (run id + position for streamed events, the inbox id for plans),
 * so React keeps the same element — and its local state — for the same event.
 */
/** A file in a Run's conversation (`file` timeline event); read it with `useRunFiles`. */
export interface RunFile {
  role: "agent" | "human";
  name: string;
  /** Absolute on the Host's machine. */
  path: string;
  contentType: string;
  size: number;
}

export type CoordinatorEvent =
  | { kind: "me"; key: string; at: string; time?: string; text: string; runId?: string }
  | {
      kind: "file";
      key: string;
      at: string;
      time?: string;
      file: RunFile;
      runId: string;
      /** The bytes of a file just sent, shown before the Host has stored it. */
      preview?: string;
    }
  | {
      kind: "coordinator";
      key: string;
      at: string;
      time?: string;
      text: string;
      live?: boolean;
      runId?: string;
    }
  | {
      kind: "system";
      key: string;
      at: string;
      /** ISO time of the event, for turn durations; `at` is the clock label. */
      time?: string;
      text: string;
      error?: string;
      isError?: boolean;
      /** A send that failed: the message to send again. */
      retryText?: string;
      changeId?: string;
      runId?: string;
    }
  | {
      kind: "tools";
      key: string;
      at: string;
      time?: string;
      items: ToolCall[];
      rows?: ToolRow[];
      runId?: string;
    }
  | {
      kind: "ask";
      key: string;
      at: string;
      runId?: string;
      id: string;
      title: string;
      why: string;
      options?: string[];
      resolved?: string;
      resolvedAt?: string;
    }
  | {
      kind: "plan";
      key: string;
      at: string;
      /** Inbox item id that carries the proposal. */
      id: string;
      goal: string;
      items: {
        /** The proposal's own task id, when the plan came from a proposal. */
        id?: string;
        title: string;
        node: string;
        nodeTitle: string;
        assignee: WorkAssignee | null;
        acceptance: string;
      }[];
      /** Every node the proposal names, in its own order, for a tree preview. */
      nodes: { id: string; title: string; parent: string | null; owner: WorkAssignee | null }[];
      newNodes: string[];
      accepted?: boolean;
    };

export type ToolKind = "bash" | "read" | "edit" | "write" | "search" | "web" | "other";
/** `stopped`: the run ended before the call returned. */
export type ToolStatus = "running" | "ok" | "error" | "stopped";

/**
 * One tool call of a run, with its two halves already collapsed onto one card
 * (32 §12.5 `tool`): what it was called, one line of what it did, what it was
 * given, what it printed, and how long it took.
 */
export interface ToolCall {
  id: string;
  /** The runtime's own name for it (`Bash`, `Read`, `shell`, `apply_patch`, …). */
  name: string;
  tool: ToolKind;
  /** One line: the command, the path, or the first telling field of the input. */
  summary: string;
  /** The whole input: the command as it is, anything else as pretty JSON. */
  input: string;
  output?: string;
  /** The runtime dropped part of the output before it reached Align. */
  outputTruncated?: boolean;
  status: ToolStatus;
  durationMs?: number;
  at: string;
}

/** A tool block's rows: one call, or a run of same-tool calls folded into one row. */
export type ToolRow =
  | { kind: "call"; call: ToolCall }
  | { kind: "group"; name: string; tool: ToolKind; calls: ToolCall[] };

/** What a divider stands for; the text is what people read, the mark is what code reads. */
export type RunMark =
  "start" | "turn" | "waiting" | "review" | "stopped" | "failed" | "interrupted";

export type Event =
  | { kind: "agent"; who: string; at: string; text: string; live?: boolean }
  | { kind: "me"; at: string; text: string }
  | { kind: "file"; at: string; file: RunFile; runId: string }
  | { kind: "tools"; items: ToolCall[]; rows?: ToolRow[] }
  | { kind: "note"; text: string }
  /** The provider's own thinking, folded behind one line (32 §12.5 `reasoning`). */
  | { kind: "reasoning"; text: string }
  /** A file the turn changed, inline in the conversation (32 §12.5 `diff`). */
  | { kind: "diff"; at: string; path: string; additions: number; deletions: number; patch?: string }
  /** What the run cost; the footer shows the latest one, the conversation none. */
  | {
      kind: "usage";
      inputTokens: number;
      outputTokens: number;
      costUsd?: number;
      basis?: "turn" | "total" | "context";
      turn?: { inputTokens: number; outputTokens: number };
    }
  /** The Host saying what it wrote for the agent; `changeId` is what undoes it (32 §8.2). */
  | { kind: "system"; at: string; text: string; changeId?: string }
  | {
      kind: "ask";
      /** A question the agent asks the person: an option or free text answers it. */
      id: string;
      title: string;
      why: string;
      options?: string[];
      resolved?: string;
      /** Clock time of the answer, once there is one. */
      resolvedAt?: string;
    }
  | { kind: "divider"; text: string; mark: RunMark };

export interface Attention {
  id: string;
  kind: "question" | "proposal" | "conflict" | "assign" | "report";
  /** `report`: what kind of news the front desk brought. */
  tone?: "progress" | "done" | "blocked" | "drift";
  task?: string;
  who: string;
  ago: string;
  title: string;
  why: string;
  options?: string[];
  files?: string[];
  proposal?: { nodes: string[]; tasks: string[] };
  /** `assign`: the agents that may take the task; answering with one dispatches it. */
  candidates?: string[];
}

export type Tone = "grey" | "blue" | "amber" | "purple" | "green" | "red";
export const STATUS: { [K in TaskStatus]: { label: string; tone: Tone } } = {
  todo: { label: "待派发", tone: "grey" },
  running: { label: "运行中", tone: "blue" },
  waiting: { label: "等你处理", tone: "amber" },
  review: { label: "待审查", tone: "purple" },
  done: { label: "已完成", tone: "green" },
};

/** A margin note on a file: the quoted passage and what the reader said about it. */
export interface Annotation {
  id: string;
  file: string;
  quote: string;
  comment: string;
  author: string;
  at: string;
  /** Set when the note was turned into a task. */
  task?: string;
}

export interface FileNode {
  name: string;
  path: string;
  children?: FileNode[];
}

/** A repository opened before, as the switcher and the first-run screen list them (32 §9). */
export interface RecentProject {
  root: string;
  name: string;
  /** Relative time of the last time it was opened. */
  opened: string;
  /** ISO time it was first added: the sidebar's order, which switching never changes. */
  added: string;
}

/** One agent worktree on disk, for the 工作区 settings page. */
export interface Worktree {
  path: string;
  /** Task the checkout belongs to, when the Host still knows which. */
  task: string | null;
  size: string;
  dirty: boolean;
  workspaceId?: string | null;
  branch?: string | null;
  commit?: string | null;
  state?: string;
  reason?: string;
  recoverable?: boolean;
  resumeRunId?: string | null;
}

export interface WorkspaceUsage {
  worktrees: Worktree[];
  /** Total of the worktrees, already formatted. */
  total: string;
  /** What "clean up merged" would remove: checkouts the Host calls ready, and their size. */
  reclaimable?: { count: number; size: string };
  /** Run directories under the state dir. */
  runs: { size: string; count: number };
}
