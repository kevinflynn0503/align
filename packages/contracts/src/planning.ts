import type { Language, Project, ProposalSource } from "./objects.js";

/*
 * Planning configuration (`.work/project/method.md` §5.2) and the pure graph
 * rules a proposal must satisfy. The Host reads the `planning:` block of
 * `.work/project.yaml` through `resolvePlanning`, so the prompt that asks for a
 * proposal and the validation that judges it are parameterised by the same
 * numbers; the mock Host and the UI use the same resolver.
 */

/** The local CLIs whose conversation history the Host can read, read-only, per repository. */
export const HISTORY_SOURCES = ["claude", "codex", "opencode", "gemini", "kiro"] as const;
export type HistorySource = (typeof HISTORY_SOURCES)[number];

/** Where a planning turn may inherit work from; the `HISTORY_SOURCES` are the local CLI histories. */
export const INHERIT_SOURCES = ["docs", "todo", "git", ...HISTORY_SOURCES] as const;
export type InheritSource = (typeof INHERIT_SOURCES)[number];

export interface PlanningConfig {
  readonly areas: { readonly min: number; readonly max: number; readonly maxDepth: number };
  /** How many tasks each proposed channel starts with (a channel may carry one more). */
  readonly tasksPerArea: { readonly initial: number };
  readonly tasks: { readonly maxTotal: number; readonly maxHours: number };
  /** Task nesting allowed inside one proposal: 1 = flat, 2 = one level of subtasks. */
  readonly splitDepth: number;
  readonly inherit: {
    readonly sources: readonly InheritSource[];
    readonly gitLogLimit: number;
    readonly cliSessionLimit: number;
    readonly cliSessionMaxAgeDays: number;
  };
  /** Dispatch the accepted tasks that have no open prerequisite. */
  readonly autoDispatch: boolean;
}

/** The part of the block a person or file may set; anything left out takes the default. */
export interface PlanningPatch {
  readonly areas?: Partial<PlanningConfig["areas"]>;
  readonly tasksPerArea?: Partial<PlanningConfig["tasksPerArea"]>;
  readonly tasks?: Partial<PlanningConfig["tasks"]>;
  readonly splitDepth?: number;
  readonly inherit?: Partial<{
    readonly sources: readonly InheritSource[];
    readonly gitLogLimit: number;
    readonly cliSessionLimit: number;
    readonly cliSessionMaxAgeDays: number;
  }>;
  readonly autoDispatch?: boolean;
}

/** One Run of the default length is 4 hours (`Project.runMaxHours`); a planned task is half of it. */
const DEFAULT_RUN_HOURS = 4;

export const DEFAULT_PLANNING: PlanningConfig = {
  areas: { min: 2, max: 7, maxDepth: 2 },
  tasksPerArea: { initial: 3 },
  tasks: { maxTotal: 24, maxHours: DEFAULT_RUN_HOURS / 2 },
  splitDepth: 1,
  inherit: {
    sources: [...INHERIT_SOURCES],
    gitLogLimit: 200,
    cliSessionLimit: 30,
    cliSessionMaxAgeDays: 90,
  },
  autoDispatch: false,
};

const integer = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;

const isSource = (value: unknown): value is InheritSource =>
  (INHERIT_SOURCES as readonly unknown[]).includes(value);

const record = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/**
 * The effective configuration: the defaults with whatever the project sets,
 * every number clamped to a range the proposal rules can work with, so a
 * hand-edited file cannot make `min` exceed `max` or ask for no tasks at all.
 */
export function resolvePlanning(
  project: (Pick<Project, "planning"> & Partial<Pick<Project, "runMaxHours">>) | null | undefined,
  override?: { readonly sources?: readonly InheritSource[] },
): PlanningConfig {
  const patch = record(project?.planning);
  const areas = record(patch.areas),
    perArea = record(patch.tasksPerArea),
    tasks = record(patch.tasks),
    inherit = record(patch.inherit);
  const d = DEFAULT_PLANNING;
  const max = integer(areas.max, 1, 20, d.areas.max);
  const min = Math.min(integer(areas.min, 0, 20, d.areas.min), max);
  const runHours = project?.runMaxHours && project.runMaxHours > 0 ? project.runMaxHours : null;
  const sources = Array.isArray(inherit.sources)
    ? [...new Set(inherit.sources.filter(isSource))]
    : [...d.inherit.sources];
  return {
    areas: { min, max, maxDepth: integer(areas.maxDepth, 1, 4, d.areas.maxDepth) },
    tasksPerArea: { initial: integer(perArea.initial, 1, 6, d.tasksPerArea.initial) },
    tasks: {
      maxTotal: integer(tasks.maxTotal, 1, 100, d.tasks.maxTotal),
      maxHours:
        typeof tasks.maxHours === "number" && tasks.maxHours > 0
          ? Math.min(24, tasks.maxHours)
          : runHours
            ? runHours / 2
            : d.tasks.maxHours,
    },
    splitDepth: integer(patch.splitDepth, 1, 3, d.splitDepth),
    inherit: {
      sources: override?.sources ? [...new Set(override.sources.filter(isSource))] : sources,
      gitLogLimit: integer(inherit.gitLogLimit, 10, 1000, d.inherit.gitLogLimit),
      cliSessionLimit: integer(inherit.cliSessionLimit, 1, 100, d.inherit.cliSessionLimit),
      cliSessionMaxAgeDays: integer(
        inherit.cliSessionMaxAgeDays,
        1,
        730,
        d.inherit.cliSessionMaxAgeDays,
      ),
    },
    autoDispatch: patch.autoDispatch === true,
  };
}

/** Throws on a value the file format cannot hold; the Host calls it before writing `project.yaml`. */
export function assertPlanningPatch(value: unknown): PlanningPatch {
  const patch = record(value);
  const known = new Set([
    "areas",
    "tasksPerArea",
    "tasks",
    "splitDepth",
    "inherit",
    "autoDispatch",
  ]);
  for (const key of Object.keys(patch))
    if (!known.has(key)) throw new Error(`Unknown planning setting: ${key}`);
  const checkNumbers = (block: unknown, keys: readonly string[]) => {
    for (const [key, v] of Object.entries(record(block)))
      if (!keys.includes(key) || typeof v !== "number" || !Number.isFinite(v) || v < 0)
        throw new Error(`Invalid planning value: ${key}`);
  };
  checkNumbers(patch.areas, ["min", "max", "maxDepth"]);
  checkNumbers(patch.tasksPerArea, ["initial"]);
  checkNumbers(patch.tasks, ["maxTotal", "maxHours"]);
  const inherit = record(patch.inherit);
  for (const [key, v] of Object.entries(inherit)) {
    if (key === "sources") {
      if (!Array.isArray(v) || !v.every(isSource)) throw new Error("Unknown inherit source");
    } else if (!["gitLogLimit", "cliSessionLimit", "cliSessionMaxAgeDays"].includes(key))
      throw new Error(`Invalid planning value: ${key}`);
    else if (typeof v !== "number" || !Number.isFinite(v) || v < 0)
      throw new Error(`Invalid planning value: ${key}`);
  }
  if (
    patch.splitDepth !== undefined &&
    (typeof patch.splitDepth !== "number" || patch.splitDepth < 0)
  )
    throw new Error("Invalid planning value: splitDepth");
  if (patch.autoDispatch !== undefined && typeof patch.autoDispatch !== "boolean")
    throw new Error("Invalid planning value: autoDispatch");
  return patch as PlanningPatch;
}

/** Merge `patch` over what the project already stores (one level deeper than a shallow spread). */
export function mergePlanning(
  stored: Project["planning"] | undefined,
  patch: PlanningPatch,
): PlanningPatch {
  const base = record(stored);
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    out[key] =
      typeof value === "object" && value !== null && !Array.isArray(value)
        ? { ...record(base[key]), ...value }
        : value;
  }
  return out as PlanningPatch;
}

// ── graph rules shared by every Host ─────────────────────────────────────────

/** `a/b/**`, `./a/b/`, `a/b/*` → `a/b`; the directory a path glob names. */
export function pathRoot(path: string): string {
  return path
    .trim()
    .replace(/^\.\//, "")
    .replace(/\/\*\*?(\/.*)?$/, "")
    .replace(/\/+$/, "");
}

/** Whether two path globs name the same directory or one sits inside the other. */
export function pathsOverlap(a: string, b: string): boolean {
  const x = pathRoot(a),
    y = pathRoot(b);
  if (!x || !y) return x === y;
  return x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}

/** The first dependency cycle in `edges` (node → prerequisites), as the ids along it, or null. */
export function dependencyCycle(edges: ReadonlyMap<string, readonly string[]>): string[] | null {
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const visit = (id: string): string[] | null => {
    if (state.get(id) === 2) return null;
    if (state.get(id) === 1) return [...stack.slice(stack.indexOf(id)), id];
    state.set(id, 1);
    stack.push(id);
    for (const next of edges.get(id) ?? []) {
      const found = visit(next);
      if (found) return found;
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };
  for (const id of edges.keys()) {
    const found = visit(id);
    if (found) return found;
  }
  return null;
}

/** Longest prerequisite chain (counted in nodes) through `edges`; assumes no cycle. */
export function dependencyDepth(edges: ReadonlyMap<string, readonly string[]>): number {
  const memo = new Map<string, number>();
  const depth = (id: string, seen: ReadonlySet<string>): number => {
    if (seen.has(id)) return 0;
    const known = memo.get(id);
    if (known !== undefined) return known;
    const next = new Set(seen).add(id);
    let longest = 0;
    for (const dep of edges.get(id) ?? []) longest = Math.max(longest, depth(dep, next));
    memo.set(id, longest + 1);
    return longest + 1;
  };
  let longest = 0;
  for (const id of edges.keys()) longest = Math.max(longest, depth(id, new Set()));
  return longest;
}

/**
 * A repository with next to nothing in it starts smaller (`method.md` §4.2): a couple of
 * channels and one or two tasks each, built around what the person said they want.
 */
export function freshPlanning(planning: PlanningConfig): PlanningConfig {
  return {
    ...planning,
    areas: { ...planning.areas, min: Math.min(1, planning.areas.min) },
    tasksPerArea: { initial: Math.min(2, planning.tasksPerArea.initial) },
    tasks: { ...planning.tasks, maxTotal: Math.min(10, planning.tasks.maxTotal) },
  };
}

/** The task body keeps where the work came from, so the evidence outlives the proposal card. */
export function goalWithSource(
  goal: string,
  source: ProposalSource | undefined,
  language: Language,
): string {
  if (!source) return goal;
  const label = language === "en" ? "Source" : "来源";
  return [goal.trim(), `${label}: ${source.kind} ${source.ref}`].filter(Boolean).join("\n\n");
}
