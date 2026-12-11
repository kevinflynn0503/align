import type {
  Agent as HostAgent,
  Annotation as HostAnnotation,
  Area,
  InboxItem,
  ProviderId,
  RecentProject as HostRecentProject,
  Run,
  RuntimeInfo,
  Table,
  Task as HostTask,
  Workspace,
  WorkspaceUsage as HostWorkspaceUsage,
} from "@align/contracts";
import { latestRun, providerForRuntime, runtimeIdOf } from "@align/contracts";

import { cliIdentity } from "../lib/cli-identity.js";
import { msg } from "../lib/i18n.js";

import type {
  Agent,
  Annotation,
  Attention,
  Item,
  ItemTable,
  Provider,
  RecentProject,
  Runtime,
  Task,
  TaskStatus,
  TreeNode,
  WorkspaceUsage,
} from "../data/model.js";

/* ── time ─────────────────────────────────────────────────────────────── */

export function rel(iso: string, nowMs = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const s = Math.max(0, Math.round((nowMs - t) / 1000));
  if (s < 45) return msg("刚刚");
  const m = Math.round(s / 60);
  if (m < 60) return msg("{0} 分钟前", m);
  const h = Math.round(m / 60);
  if (h < 24) return msg("{0} 小时前", h);
  const d = Math.round(h / 24);
  if (d === 1) return msg("昨天");
  if (d < 7) return msg("{0} 天前", d);
  const date = new Date(t);
  return msg("{0} 月 {1} 日", date.getMonth() + 1, date.getDate());
}

export function hm(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function fullDate(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const d = new Date(t);
  return msg("{0} 月 {1} 日 {2}", d.getMonth() + 1, d.getDate(), hm(iso));
}

/* ── agents & nodes ───────────────────────────────────────────────────── */

export const PROVIDER_NAME: { [K in ProviderId]: string } = {
  codex: "Codex",
  "claude-code": "Claude Code",
  opencode: "OpenCode",
};
export const providerKey = (p: ProviderId): Provider => (p === "claude-code" ? "claude" : p);
export const providerId = (p: Provider): ProviderId => (p === "claude" ? "claude-code" : p);
/** The compatibility `provider` an Agent on this runtime is written with (32 §6.1). */
export const providerOfRuntime = (runtime: string): Provider =>
  providerKey(providerForRuntime(runtime));

const TONES: [string, string][] = [
  ["#EEF2FF", "#4F46E5"],
  ["#ECFDF5", "#047857"],
  ["#FFF7ED", "#C2410C"],
  ["#FDF2F8", "#BE185D"],
  ["#F0F9FF", "#0369A1"],
  ["#F5F3FF", "#6D28D9"],
];

export function toAgents(
  agents: readonly HostAgent[],
  areas: readonly Area[],
  runtimes: readonly Pick<RuntimeInfo, "id" | "name">[] = [],
): Agent[] {
  const names = new Map(runtimes.map((r) => [r.id, r.name]));
  return agents.map((a, i) => ({
    id: a.id,
    name: a.name,
    ...(a.description !== undefined ? { description: a.description } : {}),
    ...(a.avatar !== undefined ? { avatar: a.avatar } : {}),
    ...(a.envRefs !== undefined ? { envRefs: a.envRefs } : {}),
    provider: providerKey(a.provider),
    providerName: names.get(runtimeIdOf(a)) || cliIdentity(runtimeIdOf(a)).name,
    runtime: runtimeIdOf(a),
    role: a.role ?? "worker",
    ...(a.mcp ? { mcp: a.mcp } : {}),
    disabledRuntimeSkills: [...(a.disabledRuntimeSkills ?? [])],
    skills: [...(a.skills ?? [])],
    model: a.model,
    tone: TONES[i % TONES.length]!,
    owns: areas.filter((x) => x.owner?.kind === "agent" && x.owner.id === a.id).map((x) => x.id),
    archived: a.archived,
    isolation: a.isolation,
    instructions: a.instructions,
    effort: a.effort,
    ...(a.serviceTier !== undefined ? { serviceTier: a.serviceTier } : {}),
    ...(a.maxConcurrent !== undefined ? { maxConcurrent: a.maxConcurrent } : {}),
  }));
}

export function toRuntimes(infos: readonly RuntimeInfo[]): Runtime[] {
  return infos.map((r) => {
    const vm: Runtime = {
      id: r.id,
      supportsImages: r.supportsImages === true,
      key: r.key,
      name: r.name,
      kind: r.kind,
      status: r.status,
      models: [...r.models],
      ...(r.modelCatalog?.length
        ? {
            modelCatalog: r.modelCatalog.map((m) => ({
              ...m,
              ...(m.efforts ? { efforts: [...m.efforts] } : {}),
              ...(m.serviceTiers
                ? { serviceTiers: m.serviceTiers.map((tier) => ({ ...tier })) }
                : {}),
            })),
          }
        : {}),
      ...(r.unavailableModels?.length
        ? { unavailableModels: r.unavailableModels.map((item) => ({ ...item })) }
        : {}),
      efforts: [...r.efforts],
      ...(r.env ? { env: { ...r.env } } : {}),
    };
    if (r.binary) vm.binary = r.binary;
    if (r.version) vm.version = r.version;
    if (r.message) vm.message = r.message;
    if (r.probedAt) {
      vm.probed = rel(r.probedAt);
      vm.probedAt = r.probedAt;
    }
    if (r.binaryOverride) vm.binaryOverride = r.binaryOverride;
    return vm;
  });
}

export function toNodes(areas: readonly Area[]): TreeNode[] {
  return areas.map((a) => ({
    id: a.id,
    title: a.title,
    dependsOn: a.dependsOn ?? [],
    dependencies: a.dependencies ?? [],
    parent: a.parentId,
    owner: a.owner,
    summary: a.summary,
    ...(a.acceptance !== undefined ? { acceptance: a.acceptance } : {}),
    ...(a.result
      ? {
          result: {
            summary: a.result.summary,
            checks: a.result.checks.map((check) => ({ ...check })),
          },
        }
      : {}),
    dir: a.dir,
    paths: [...a.paths],
    docs: [...a.docs],
    ...(a.workType !== undefined ? { workType: a.workType } : {}),
    ...(a.workState !== undefined ? { workState: a.workState } : {}),
    ...(a.ownerLabel !== undefined ? { ownerLabel: a.ownerLabel } : {}),
    ...(a.policy ? { policy: { ...a.policy } } : {}),
  }));
}

/* ── tasks ────────────────────────────────────────────────────────────── */

const isLive = (r: Run) => r.outcome === "running" || r.outcome === "waiting_human";

/**
 * Task id → the record that links to it, so a task can name where it came
 * from (33 §7 C3): a row's `task` cell, or — a `.work` requirement or defect
 * being a node of its own — the task hanging directly under that node.
 */
function recordLinks(
  tables: readonly Table[],
  tasks: readonly HostTask[],
): Map<string, Task["fromRecord"]> {
  const out = new Map<string, Task["fromRecord"]>();
  const rows = new Map<string, Task["fromRecord"]>();
  for (const table of tables)
    for (const row of table.rows) {
      rows.set(row.id, { table: table.id, title: table.title, id: row.id });
      const taskId = row.values["task"];
      if (taskId && !out.has(taskId))
        out.set(taskId, { table: table.id, title: table.title, id: row.id });
    }
  for (const t of tasks) {
    const under = rows.get(t.areaId);
    if (under && !out.has(t.id)) out.set(t.id, under);
  }
  return out;
}

export function toTasks(
  tasks: readonly HostTask[],
  runs: readonly Run[],
  workspaces: readonly Workspace[],
  inbox: readonly InboxItem[],
  tables: readonly Table[] = [],
): Task[] {
  const fromRecord = recordLinks(tables, tasks);
  return tasks.map((t) => {
    const run = latestRun(runs, t.id);
    const ws = run
      ? workspaces.find((w) => w.id === run.workspaceId)
      : workspaces.find((w) => w.taskId === t.id);
    const pending = inbox.find((i) => i.taskId === t.id && i.kind === "question");
    const last =
      run?.lastActivity && run.lastActivity > t.updatedAt ? run.lastActivity : t.updatedAt;
    const unfinished =
      run?.outcome === "interrupted" || run?.outcome === "stopped" || run?.outcome === "failed";
    const vm: Task = {
      id: t.id,
      title: t.title,
      dependsOn: t.dependsOn ?? [],
      dependencies: t.dependencies ?? [],
      node: t.areaId,
      parent: t.parentId,
      status: t.status,
      assignee: t.assignee,
      summary: run?.summary ?? t.goal ?? t.acceptance,
      acceptance: t.acceptance,
      ...(t.result
        ? {
            result: {
              summary: t.result.summary,
              checks: t.result.checks.map((check) => ({ ...check })),
            },
          }
        : {}),
      ...(t.goal !== undefined ? { goal: t.goal } : {}),
      updated: rel(last),
      updatedAtMs: Date.parse(last) || 0,
      created: fullDate(t.createdAt),
      interrupted: unfinished,
      ...(unfinished && run
        ? {
            lastWork: {
              agentId: run.agentId,
              outcome: run.outcome as "stopped" | "interrupted" | "failed",
              at: rel(run.endedAt ?? run.lastActivity ?? run.startedAt),
            },
          }
        : {}),
      ...(t.workType !== undefined ? { workType: t.workType } : {}),
      ...(t.workState !== undefined ? { workState: t.workState } : {}),
      ...(t.ownerLabel !== undefined ? { ownerLabel: t.ownerLabel } : {}),
    };
    if (ws?.branch) vm.branch = ws.branch;
    const source = fromRecord.get(t.id);
    if (source) vm.fromRecord = source;
    if (run) {
      vm.runId = run.id;
      vm.runLive = isLive(run);
      if (run.model) vm.runModel = run.model;
      if (run.effort) vm.runEffort = run.effort;
      if (run.changedFiles) vm.changed = run.changedFiles;
    }
    // the Host owns the status; a failed run leaves the task on `todo` and says so here
    if (pending) vm.note = pending.title;
    else if (t.status === "todo" && run?.outcome === "failed") vm.note = msg("上次执行失败");
    return vm;
  });
}

/* ── records ──────────────────────────────────────────────────────────── */

const STANDARD = new Set(["title", "status", "area", "assignee", "desc", "task"]);
const asStatus = (v: string | undefined): TaskStatus =>
  v && v in ({ todo: 1, running: 1, waiting: 1, review: 1, done: 1 } as const)
    ? (v as TaskStatus)
    : "todo";

export function toTables(tables: readonly Table[]): ItemTable[] {
  return tables.map((t) => ({
    id: t.id,
    title: t.title,
    columns: t.columns.map((c) => ({
      key: c.key,
      label: c.label,
      type: c.type,
      ...(c.options ? { options: [...c.options] } : {}),
      ...(c.optionLabels ? { optionLabels: { ...c.optionLabels } } : {}),
      ...(c.readOnly !== undefined ? { readOnly: c.readOnly } : {}),
    })),
    rows: t.rows.map<Item>((r) => {
      const values: { [key: string]: string } = {};
      for (const [k, v] of Object.entries(r.values)) if (!STANDARD.has(k)) values[k] = v;
      return {
        id: r.id,
        table: t.id,
        title: r.values["title"] ?? "",
        node: r.values["area"] ?? "",
        status: t.columns.some((c) => c.key === "status" && c.type === "select")
          ? (r.values["status"] ?? "")
          : asStatus(r.values["status"]),
        desc: r.values["desc"] ?? "",
        assignee: r.values["assignee"] || null,
        task: r.values["task"] || null,
        updated: rel(r.updatedAt),
        values,
      };
    }),
  }));
}

/* ── inbox ────────────────────────────────────────────────────────────── */

export function toAttention(
  items: readonly InboxItem[],
  areas: readonly Area[],
  coordinatorId: string | null,
): Attention[] {
  return [...items]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map((i) => {
      const a: Attention = {
        id: i.id,
        kind: i.kind,
        who: i.agentId ?? coordinatorId ?? "",
        ago: rel(i.createdAt),
        title: i.title,
        why: i.body,
      };
      if (i.taskId) a.task = i.taskId;
      if (i.kind === "question") a.options = [...i.options];
      if (i.kind === "conflict") a.files = [...i.files];
      if (i.kind === "assign") a.candidates = [...i.candidates];
      if (i.kind === "report") a.tone = i.tone;
      if (i.kind === "proposal") {
        const known = new Map(areas.map((x) => [x.id, x.title]));
        a.proposal = {
          nodes: i.proposal.areas.filter((x) => !known.has(x.id)).map((x) => x.title),
          tasks: i.proposal.tasks.map((t) => t.title),
        };
      }
      return a;
    });
}

/* ── projects & workspaces (32 §9) ────────────────────────────────────── */

const UNITS = ["B", "KB", "MB", "GB", "TB"];

/** Bytes as one short human string; the settings page never shows a raw number. */
export function size(bytes: number): string {
  let n = Math.max(0, bytes);
  let unit = 0;
  while (n >= 1024 && unit < UNITS.length - 1) {
    n /= 1024;
    unit += 1;
  }
  return `${n < 10 && unit > 0 ? n.toFixed(1) : Math.round(n)} ${UNITS[unit]}`;
}

export function toRecents(list: readonly HostRecentProject[]): RecentProject[] {
  return list.map((r) => ({
    root: r.repoRoot,
    name: r.name,
    opened: rel(r.lastOpenedAt),
    added: r.addedAt,
  }));
}

export function toUsage(usage: HostWorkspaceUsage): WorkspaceUsage {
  return {
    worktrees: usage.worktrees.map((w) => ({
      path: w.path,
      task: w.taskId,
      size: size(w.bytes),
      dirty: w.dirty,
      workspaceId: w.workspaceId ?? null,
      branch: w.branch ?? null,
      commit: w.commit ?? null,
      state: w.state ?? "",
      reason: w.reason ?? "",
      recoverable: w.recoverable ?? false,
      resumeRunId: w.resumeRunId ?? null,
    })),
    total: size(usage.worktrees.reduce((sum, w) => sum + w.bytes, 0)),
    reclaimable: {
      count: usage.worktrees.filter((w) => w.state === "ready").length,
      size: size(
        usage.worktrees.filter((w) => w.state === "ready").reduce((n, w) => n + w.bytes, 0),
      ),
    },
    runs: { size: size(usage.runs.bytes), count: usage.runs.runs },
  };
}

export function toAnnotations(list: readonly HostAnnotation[]): Annotation[] {
  return list.map((a) => {
    const vm: Annotation = {
      id: a.id,
      file: a.path,
      quote: a.quote,
      comment: a.comment,
      author: a.author,
      at: rel(a.createdAt),
    };
    if (a.taskId) vm.task = a.taskId;
    return vm;
  });
}
