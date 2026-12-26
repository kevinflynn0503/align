import type { WorkAssignee } from "./assignment.js";

/*
 * The eight user-facing objects (docs/product/29 §2.1). Project, Area, Task
 * and Agent live as files under `.work/`; Run, Workspace, InboxItem and
 * Review are runtime facts the Host keeps in SQLite and can rebuild.
 *
 * Two record objects sit next to them (docs/product/29 §3.3): Table (the
 * 需求 / 缺陷 pools) and Annotation (a comment pinned to a quote in a file).
 * Both are files under `.work/` as well.
 */

export type ProviderId = "codex" | "claude-code" | "opencode";

export type TaskStatus = "todo" | "running" | "waiting" | "review" | "done";

/** `interrupted`: the Host restarted under a live Run; it can be resumed (32 §4.5, §11.4). */
export type RunOutcome =
  "running" | "waiting_human" | "done" | "failed" | "stopped" | "interrupted";

export type IsolationMode = "worktree" | "shared";

/**
 * Language of everything the Host itself authors for the Agent or the person:
 * prompts, MCP tool descriptions, Run events, error messages. User-authored
 * content (titles, instructions, documents) is passed through untouched.
 */
export type Language = "zh" | "en";

/**
 * Reasoning effort a provider is asked for; `""` leaves the provider's default.
 * The vocabulary is the runtime's own (`RuntimeInfo.efforts`: Claude Code has
 * `xhigh` and `max`, Codex `minimal`), so it is a plain string.
 */
export type Effort = string;

/** How a Run's branch lands on the base branch (32 §10.1). */
export type MergeStrategy = "ff" | "merge" | "squash";

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly repoRoot: string;
  /** Workflow files provide project data; Agent execution remains a separate capability. */
  readonly dataMode?: "legacy" | "workflow";
  readonly workTypes?: readonly WorkTypeDefinition[];
  /** Commands run after a Run finishes; their exit codes show up in Review. */
  readonly checks: readonly string[];
  readonly defaultProvider: ProviderId;
  /** The front Agent ("总负责") that plans and decomposes goals. `null` until a human picks one. */
  readonly coordinatorId: string | null;
  /** Language of the agent-facing side (see `Language`). Defaults to `"zh"`. */
  readonly language: Language;
  /** Minutes a turn may stay silent before the Run is interrupted (32 §10.1; absent = 30). */
  readonly turnIdleTimeoutMin?: number;
  /** Wall-clock hours one Run may take (absent = 4). */
  readonly runMaxHours?: number;
  /** How many Runs may execute at once in this repository (absent = no limit). */
  readonly maxParallelRuns?: number;
  /** Branch Runs start from and merge into (absent = the repository's current branch). */
  readonly baseBranch?: string;
  /** Absent = `merge`. */
  readonly mergeStrategy?: MergeStrategy;
  /**
   * Shell commands run once in a freshly created worktree, in order, before
   * the Agent's first turn there (`pnpm install`: a worktree has no
   * `node_modules`, and without them `checks` cannot pass). Each gets ten
   * minutes; output goes to the Run's `stderr.log`; a failure is reported on
   * the timeline and the dispatch goes ahead regardless.
   */
  readonly setup?: readonly string[];
  /** Repo-relative directory of the project's own Skills (32 §10.1); absent = none. */
  readonly skillsDir?: string;
  /** The `planning:` block of `project.yaml`; read through `resolvePlanning`, which fills the defaults. */
  readonly planning?: import("./planning.js").PlanningPatch;
}

export interface WorkTypeDefinition {
  readonly id: string;
  readonly label: string;
  readonly role: "project" | "scope" | "work" | "task";
  readonly states: readonly string[];
  readonly stateLabels: Readonly<Record<string, string>>;
  readonly children: readonly string[];
}

/** Where a context entry stands: only adopted ones are shared as current. Absent in the file means adopted. */
export type ContextStatus = "draft" | "adopted" | "archived";

/** What `context.health` reports; every list is empty on a healthy project. */
export interface ContextHealthReport {
  readonly missingFiles: readonly { readonly id: string; readonly path: string }[];
  readonly missingOwners: readonly { readonly id: string; readonly owner: string }[];
  readonly duplicates: readonly {
    readonly by: "path" | "title";
    readonly value: string;
    readonly ids: readonly string[];
  }[];
  readonly overBudget: readonly {
    readonly channelId: string;
    readonly adopted: number;
    readonly limit: number;
  }[];
  readonly unverified: readonly { readonly id: string; readonly verifiedAt: string | null }[];
  /** Values in `context.yaml` that were ignored because they are not valid. */
  readonly invalid: readonly string[];
}

/** A registered context item or collection; paths are relative to the repository. */
export interface ContextResource {
  readonly id: string;
  readonly title: string;
  readonly path: string;
  readonly kind: string;
  readonly ownerId: string | null;
  readonly state: string;
  /** Absent means adopted, so entries written before this field existed are unchanged. */
  readonly status?: ContextStatus;
  /** ISO date (`YYYY-MM-DD`) a person or curator last checked the entry still holds. */
  readonly verifiedAt?: string;
  readonly navigation?: boolean;
  readonly preview?:
    | { readonly kind: "component"; readonly exportName?: string }
    | {
        readonly kind: "dev-server";
        readonly cwd: string;
        readonly script: string;
        readonly runner: "pnpm" | "npm";
        readonly readyPath: string;
        readonly timeoutMs?: number;
        /** Registered flags that force the child to the Host-selected loopback address and port. */
        readonly hostArg: string;
        readonly portArg: string;
      };
}

export interface ChannelExecutionPolicy {
  /** Default `true`: tasks dispatched in this channel run in isolated git worktrees unless disabled. */
  readonly worktreeIsolation?: boolean;
  /** Default `true`: require cross-model adversarial review evidence before candidate acceptance. */
  readonly adversarialGate?: boolean;
  /** Default `true`: automatically inject channel-pinned docs from `.work/pins.yaml` into dispatch context. */
  readonly autoInjectPinnedDocs?: boolean;
}

export interface Area {
  readonly id: string;
  readonly title: string;
  readonly parentId: string | null;
  /** Explicit project identity; null inherits the nearest ancestor assignment. */
  readonly owner: WorkAssignee | null;
  /** Code globs this area is responsible for. Informational for the UI, authoritative for context. */
  readonly paths: readonly string[];
  /** Informational path only; files are always explicit references in docs. The file Host returns "". */
  readonly dir: string;
  readonly summary: string;
  readonly acceptance?: string;
  readonly result?: {
    readonly summary: string;
    readonly checks: readonly { readonly name: string; readonly status: string }[];
  };
  /**
   * Repo-relative paths of documents a human registered onto this node, in the
   * order they were added. They join the node's own three context files when a
   * Task here is dispatched (`contextFilesFor`).
   */
  readonly docs: readonly string[];
  readonly workType?: string;
  readonly workState?: string;
  readonly ownerLabel?: string;
  readonly dependsOn?: readonly string[];
  readonly dependencies?: readonly WorkDependency[];
  /** Persisted channel execution switches stored in `.work/nodes.yaml` metadata. */
  readonly policy?: ChannelExecutionPolicy;
}

/** Current readback of a direct or transitive prerequisite, including design/work nodes. */
export interface WorkDependency {
  readonly id: string;
  readonly title: string;
  readonly state: string;
  readonly fulfilled: boolean;
  readonly revision: string;
}

export interface Task {
  readonly id: string;
  readonly title: string;
  /** The task's own description, kept separately from its acceptance criteria. */
  readonly goal?: string;
  readonly areaId: string;
  readonly parentId: string | null;
  readonly status: TaskStatus;
  /** Explicit project identity; null inherits the nearest ancestor assignment. */
  readonly assignee: WorkAssignee | null;
  readonly acceptance: string;
  readonly result?: Area["result"];
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly workType?: string;
  readonly workState?: string;
  readonly ownerLabel?: string;
  readonly dependsOn?: readonly string[];
  readonly dependencies?: readonly WorkDependency[];
  /** Content identity; status/owner/activity-only edits do not change the execution input. */
  readonly inputRevision?: string;
}

export interface Agent {
  readonly description?: string;
  readonly avatar?: import("./agent-configuration.js").AgentAvatarConfig | null;
  /** Child credential variable → source environment variable NAME. Values never enter Agent records. */
  readonly envRefs?: Readonly<Record<string, string>>;
  readonly mcp?: import("./mcp.js").AgentMcpConfig;
  readonly disabledRuntimeSkills?: readonly import("./skills.js").NativeSkillRef[];
  readonly id: string;
  readonly name: string;
  readonly provider: ProviderId;
  readonly model: string;
  readonly instructions: string;
  readonly isolation: IsolationMode;
  /**
   * Reasoning effort; `""` = provider default. The selected driver applies
   * the CLI's declared flag or advertised config option and reports unsupported
   * explicit choices rather than silently dropping them.
   */
  readonly effort: Effort;
  /** Runtime-native execution tier scoped to `model` (e.g. Codex `fast` / `standard`). */
  readonly serviceTier?: string;
  readonly archived: boolean;
  /**
   * Which runtime drives this Agent (32 §6.1): `claude`, `codex`, `antigravity`,
   * `acp:<key>` or `oneshot:pi`. Absent on files written before the field existed; then
   * it is derived from `provider` (`runtimeIdOf`). `provider` stays for
   * compatibility and is kept consistent with `runtime` on save.
   */
  readonly runtime?: string;
  /** Only affects the prompt's role paragraph and which guidance skills are injected (32 §6.1); never what the Agent may call. Absent = `worker`. */
  readonly role?: AgentRole;
  /** Maximum concurrent task Runs allowed for this Agent Profile; absent = 1 (additional dispatches queue cleanly). */
  readonly maxConcurrent?: number;
  /** Repo-relative Skill directories or immutable user-library refs (`lib:<name>@<sha>`). */
  readonly skills?: readonly string[];
}

export type AgentRole = "worker" | "coordinator" | "reviewer";

export type RuntimeKind = "acp" | "oneshot" | "sidecar";

/** `unprobed` is the state before the first probe of this Host process (or a fresh state directory). */
export type RuntimeStatus =
  "ready" | "missing" | "unauthenticated" | "outdated" | "error" | "unprobed";

export interface RuntimeModelServiceTier {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
}

export interface RuntimeUnavailableModel {
  readonly id: string;
  readonly label: string;
  readonly reason?: string;
}

export interface RuntimeModelOption {
  readonly id: string;
  readonly label?: string;
  readonly provider?: string;
  readonly default?: boolean;
  /** Per-model reasoning/effort tokens reported by the CLI (e.g. `low`, `medium`, `high`, `xhigh`, `max`, `ultra`). */
  readonly efforts?: readonly string[];
  readonly defaultEffort?: string;
  /** Runtime-native execution tiers advertised for this model (e.g. Codex Speed). */
  readonly serviceTiers?: readonly RuntimeModelServiceTier[];
}

/**
 * One runtime of the catalog (32 §5.3) as the settings page and the Agent
 * editor see it: identity, what the last probe found, and the vocabularies
 * (models, efforts) the editor offers.
 */
export interface RuntimeInfo {
  readonly supportsImages?: boolean;
  /** Runtime id as written in an Agent file: `claude`, `codex`, `antigravity`, `acp:opencode`, `oneshot:pi`. */
  readonly id: string;
  /** Catalog key of the CLI behind it, e.g. `claude`, `codex`, `antigravity`, `opencode`. */
  readonly key: string;
  readonly name: string;
  readonly kind: RuntimeKind;
  readonly status: RuntimeStatus;
  /** Absolute path of the binary that answered, when one did. */
  readonly binary?: string;
  readonly version?: string;
  /** Human sentence from the probe: login hint, minimum version, error. */
  readonly message?: string;
  readonly models: readonly string[];
  /** Rich per-model catalog from Multica model discovery (labels, defaults, per-model efforts, service tiers). */
  readonly modelCatalog?: readonly RuntimeModelOption[];
  /** Models named by the runtime that cannot run on this CLI version (with upgrade remedy). */
  readonly unavailableModels?: readonly RuntimeUnavailableModel[];
  readonly efforts: readonly string[];
  /** ISO time of the probe these fields come from. */
  readonly probedAt?: string;
  /** The user's own path for this CLI (`ALIGN_<KEY>_BIN`), when set. */
  readonly binaryOverride?: string;
  /**
   * Environment variables the user gives this CLI on every probe and every
   * launch (a guard wrapper's `CLAUDE_GUARD_ASSUME_YES=1`, a proxy); absent
   * when none are set. The Run's own `ALIGN_*` variables take precedence.
   */
  readonly env?: Readonly<Record<string, string>>;
}

export interface Run {
  readonly id: string;
  readonly taskId: string;
  readonly channelId?: string;
  readonly conversationId?: string;
  readonly contextSnapshotId?: string;
  readonly agentId: string;
  readonly workspaceId: string;
  /** Model this Run was started with: the Agent's, or a per-turn override. `""` = provider default. */
  readonly model: string;
  /** Effort this Run was started with, same rule as `model`. */
  readonly effort: string;
  /** Service tier this Run was started with, same rule as `model` (e.g. Codex `fast` / `standard`). */
  readonly serviceTier?: string;
  readonly outcome: RunOutcome;
  readonly startedAt: string;
  readonly endedAt: string | null;
  /** Agent's own closing summary; never treated as completion. */
  readonly summary: string | null;
  readonly changedFiles: number;
  readonly lastActivity: string;
  /**
   * Why this Run exists (36 §7): a task Run, a chat with the person, or a
   * supervision turn the Host started on a stop point. Absent = task or chat.
   */
  readonly purpose?: "chat" | "supervision";
  /**
   * The Run exists but waits for a repo concurrency slot (32 §8.3); its first
   * turn has not started. Set by the Host while parked, `false` once it runs.
   * In memory only: a Host restart never resumes a parked Run.
   */
  readonly queued?: boolean;
}

export interface Workspace {
  readonly id: string;
  readonly kind: IsolationMode;
  readonly path: string;
  readonly branch: string | null;
  readonly baseCommit: string;
  readonly dirty: boolean;
  /** Absent on legacy checkouts. New and restored worktrees persist preparation across Host restarts. */
  readonly setupPhase?: "pending" | "ready" | "failed";
  readonly taskId: string | null;
  readonly origin?: {
    readonly ref: string;
    readonly uncommittedPaths: readonly string[];
    readonly included: boolean;
  };
}

export type InboxKind = "question" | "proposal" | "conflict" | "assign" | "report";

export interface InboxItemBase {
  readonly id: string;
  readonly kind: InboxKind;
  readonly runId: string | null;
  readonly taskId: string | null;
  readonly agentId: string | null;
  readonly createdAt: string;
  readonly title: string;
  readonly body: string;
}

export interface QuestionItem extends InboxItemBase {
  readonly kind: "question";
  readonly options: readonly string[];
}

export interface ProposalItem extends InboxItemBase {
  readonly kind: "proposal";
  readonly proposal: TreeProposal;
}

export interface ConflictItem extends InboxItemBase {
  readonly kind: "conflict";
  readonly files: readonly string[];
}

/**
 * Nobody owns the task the Host was asked to wake (32 §8.1 rule 1): a person
 * picks one of `candidates`, which assigns the Task and dispatches it.
 */
export interface AssignItem extends InboxItemBase {
  readonly kind: "assign";
  readonly taskId: string;
  /** Agent ids that may take it: every Agent that is not archived. */
  readonly candidates: readonly string[];
}

/**
 * The supervisor telling the person something worth their attention (36 §7):
 * progress, quality, a deviation. It is read, not answered; resolving it just
 * marks it seen.
 */
export interface ReportItem extends InboxItemBase {
  readonly kind: "report";
  /** What kind of news: progress / done / blocked / drift. */
  readonly tone: "progress" | "done" | "blocked" | "drift";
}

export type InboxItem = QuestionItem | ProposalItem | ConflictItem | AssignItem | ReportItem;

/**
 * 共同理解 (36 §3.3): what the person and the agents currently agree this
 * piece of work is. Four sections; each remembers who wrote it last. The
 * project-wide one is what the alignment panel shows.
 */
export type UnderstandingSection = "goal" | "boundaries" | "current" | "open";

export interface UnderstandingEntry {
  readonly text: string;
  /** `human` — the person typed it; `agent` — the supervisor wrote it. */
  readonly source: "human" | "agent";
  readonly updatedAt: string | null;
}

export interface Understanding {
  /** `null` = the project; otherwise an Area id. */
  readonly areaId: string | null;
  readonly goal: UnderstandingEntry;
  readonly boundaries: UnderstandingEntry;
  readonly current: UnderstandingEntry;
  readonly open: UnderstandingEntry;
}

/** Where a proposed task came from: a plan document, a TODO, a commit, a branch or an earlier conversation. */
export interface ProposalSource {
  readonly kind: "doc" | "todo" | "git" | "branch" | "conversation";
  /** Path and line, commit, branch name or session id, as the agent saw it. */
  readonly ref: string;
}

/** One task of a proposal; `id`, `parentId` and `dependsOn` name proposed tasks or existing ones. */
export type ProposalTask = Pick<Task, "id" | "title" | "areaId" | "parentId" | "acceptance"> & {
  readonly goal?: string;
  readonly dependsOn?: readonly string[];
  readonly assignee?: WorkAssignee | null;
  readonly source?: ProposalSource;
};

/** A proposed change to the area/task tree, waiting for a human to accept. */
export interface TreeProposal {
  readonly areas: readonly Omit<Area, "dir">[];
  readonly tasks: readonly ProposalTask[];
}

export interface CheckResult {
  readonly command: string;
  readonly exitCode: number;
  readonly tail: string;
}

export interface FileDiff {
  readonly path: string;
  readonly additions: number;
  readonly deletions: number;
  readonly patch: string;
}

/** One finding of an independent review; `blocking` ones must be resolved before the candidate lands. */
export interface ReviewFinding {
  readonly severity: "blocking" | "major" | "minor";
  readonly text: string;
  readonly path?: string;
}

/** A reviewer Agent's judgement of a candidate, recorded through `review.verdict`. */
export interface ReviewVerdict {
  readonly verdict: "pass" | "changes_requested";
  readonly summary: string;
  readonly findings: readonly ReviewFinding[];
  /** The reviewing Agent and the Run it judged in. */
  readonly agentId: string;
  readonly runId: string;
  readonly at: string;
}

/** Where a rejection reason went when it was decided. */
export type RejectDelivery = "started" | "queued" | "waiting";

export interface Review {
  readonly runId: string;
  readonly taskId: string;
  /** Verdicts of independent reviewers, oldest first; the last one stands. */
  readonly verdicts?: readonly ReviewVerdict[];
  readonly files: readonly FileDiff[];
  readonly checks: readonly CheckResult[];
  readonly decision: "pending" | "merged" | "rejected";
  readonly rejectReason: string | null;
  /**
   * Where the rejection reason went: a Run started with it, a Run queued behind
   * the Agent's other work carries it, or it waits for the task's next Run
   * (prerequisites changed, no free Agent). `delivered` once a Run's input held it.
   */
  readonly rejectDelivery?: RejectDelivery | "delivered";
  /** The Run whose input carried the rejection reason; later Runs do not repeat it. */
  readonly rejectDeliveredTo?: string;
  readonly decidedAt: string | null;
  readonly version?: {
    readonly candidateCommit: string;
    readonly candidateTree: string;
    readonly candidateState: string;
    readonly targetBranch: string;
    readonly targetCommit: string;
    readonly checkedAt: string;
  };
  readonly mergedCommit?: string;
  readonly cleanupError?: string;
}

/**
 * How a Table column is rendered and edited. `status` holds TaskStatus words,
 * `area` an Area id, `agent` an Agent id, `task` a linked Task id (each may be
 * `""`), `select` one of the column's `options`, `date` an ISO date.
 */
export type ColumnType = "text" | "select" | "status" | "agent" | "area" | "date" | "task";

export interface TableColumn {
  readonly key: string;
  readonly label: string;
  readonly type: ColumnType;
  readonly options?: readonly string[];
  readonly optionLabels?: Readonly<Record<string, string>>;
  readonly readOnly?: boolean;
}

/**
 * A record table ("多维表格", docs/product/29 §3.3) such as 需求 or 缺陷.
 * Every table carries the base columns `title`, `status`, `area`, `assignee`,
 * `desc` and `task` (see `baseTableColumns`) and may add its own after them.
 */
export interface Table {
  /** The single work type projected by a definition-backed table. */
  readonly nodeType?: string;
  readonly id: string;
  readonly title: string;
  readonly columns: readonly TableColumn[];
  readonly rows: readonly TableRow[];
}

/** One record. `values` is keyed by column key; every column is present, missing cells are `""`. */
export interface TableRow {
  readonly id: string;
  readonly values: { readonly [key: string]: string };
  readonly updatedAt: string;
}

/** A comment pinned to a quoted passage of a file ("批注"). */
export interface Annotation {
  readonly id: string;
  /** Repo-relative path of the annotated file. */
  readonly path: string;
  /** The passage the comment is about, verbatim. */
  readonly quote: string;
  /** Absent only on pre-versioning records; those records are shown as unbound, never guessed. */
  readonly anchor?: import("./document-version-tools.js").DocumentAnnotationAnchor;
  readonly comment: string;
  /** An Agent id, or a free-form human name. */
  readonly author: string;
  readonly createdAt: string;
  readonly taskId: string | null;
}
