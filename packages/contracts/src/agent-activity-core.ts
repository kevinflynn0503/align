import type { Agent, Run, Task } from "./objects.js";
import {
  agentActivityGroupId,
  isAgentActivityRunLive,
  DEFAULT_AGENT_ACTIVITY_WINDOW_DAYS,
  MAX_AGENT_ACTIVITY_WINDOW_DAYS,
  DEFAULT_AGENT_ACTIVITY_HISTORY_LIMIT,
  MAX_AGENT_ACTIVITY_HISTORY_LIMIT,
  type AgentActivityQuery,
  type AgentActivityHistoryQuery,
  type AgentActivityGroup,
  type AgentActivitySummary,
  type AgentActivityDay,
  type AgentActivityExecutionCounts,
  type AgentActivitySnapshot,
  type AgentActivityHistoryPage,
} from "./agent-activity.js";

export interface AgentActivityFacts {
  readonly agents: readonly Agent[];
  readonly tasks: readonly Task[];
  readonly runs: readonly Run[];
}
export interface AgentActivityContext {
  readonly repoRoot: string;
  readonly now: string;
}
interface Selection {
  readonly agentIds: readonly string[] | null;
  readonly requestedFrom: string | null;
  readonly requestedTo: string | null;
  readonly timeZone: string;
  readonly purpose: "user" | "supervision" | "all";
  readonly limit: number;
}
interface Window {
  readonly from: string;
  readonly to: string;
  readonly asOf: string;
}
interface HistoryWindow extends Omit<Window, "from"> {
  readonly from: string | null;
}
interface Cursor extends HistoryWindow {
  readonly version: 1;
  readonly scope: string;
  readonly afterAt: string;
  readonly afterId: string;
}
const DAY = 86_400_000;
const CURSOR_PREFIX = "agent-activity:1:";
const MAX_CURSOR_LENGTH = 32_000;
const lexical = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const at = (run: Run) => Date.parse(run.startedAt);
const byStart = (a: Run, b: Run) => at(a) - at(b) || lexical(a.id, b.id);
const byGroup = (a: AgentActivityGroup, b: AgentActivityGroup) =>
  Date.parse(b.lastStartedAt) - Date.parse(a.lastStartedAt) || lexical(a.id, b.id);

/** Accept ISO dates or instants, but never Date.parse's normalized impossible dates. */
function instant(value: unknown, name: string): string {
  if (typeof value !== "string") throw new Error(`Invalid activity ${name}`);
  const match =
    /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/u.exec(
      value,
    );
  const time = Date.parse(value);
  if (!match || !Number.isFinite(time)) throw new Error(`Invalid activity ${name}`);
  const year = Number(match[1]),
    month = Number(match[2]),
    day = Number(match[3]);
  const calendar = new Date(0);
  calendar.setUTCFullYear(year, month - 1, day);
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day ||
    (match[4] !== undefined &&
      (Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6]) > 59))
  )
    throw new Error(`Invalid activity ${name}`);
  return new Date(time).toISOString();
}

function selection(query: AgentActivityHistoryQuery): Selection {
  if (!query || typeof query !== "object" || Array.isArray(query))
    throw new Error("Invalid activity query");
  let agentIds: readonly string[] | null = null;
  if (query.agentIds !== undefined) {
    if (
      !Array.isArray(query.agentIds) ||
      query.agentIds.length > 500 ||
      query.agentIds.some((id) => typeof id !== "string" || !id.trim() || id.length > 500)
    )
      throw new Error("Invalid activity agent filter");
    agentIds = [...new Set(query.agentIds)].sort(lexical);
  }
  let timeZone: string;
  try {
    if (query.timeZone !== undefined && (typeof query.timeZone !== "string" || !query.timeZone))
      throw new Error();
    timeZone = new Intl.DateTimeFormat("en", {
      timeZone: query.timeZone ?? "UTC",
    }).resolvedOptions().timeZone;
  } catch {
    throw new Error("Invalid activity time zone");
  }
  const purpose = query.purpose ?? "user";
  if (!["user", "supervision", "all"].includes(purpose))
    throw new Error("Invalid activity purpose");
  const limit = query.limit ?? DEFAULT_AGENT_ACTIVITY_HISTORY_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_AGENT_ACTIVITY_HISTORY_LIMIT)
    throw new Error("Invalid activity limit");
  return {
    agentIds,
    requestedFrom: query.from === undefined ? null : instant(query.from, "from"),
    requestedTo: query.to === undefined ? null : instant(query.to, "to"),
    timeZone,
    purpose,
    limit,
  };
}

function windowFor(selected: Selection, asOf: string): Window;
function windowFor(selected: Selection, asOf: string, history: true): HistoryWindow;
function windowFor(selected: Selection, asOf: string, history = false): Window | HistoryWindow {
  const to = new Date(
    Math.min(Date.parse(selected.requestedTo ?? asOf), Date.parse(asOf)),
  ).toISOString();
  const from =
    selected.requestedFrom ??
    (history
      ? null
      : new Date(Date.parse(to) - DEFAULT_AGENT_ACTIVITY_WINDOW_DAYS * DAY).toISOString());
  const width = from === null ? Infinity : Date.parse(to) - Date.parse(from);
  if (width <= 0 || (!history && width > MAX_AGENT_ACTIVITY_WINDOW_DAYS * DAY))
    throw new Error("Invalid activity window");
  return { from, to, asOf };
}
const scopeFor = (repoRoot: string, selected: Selection) =>
  JSON.stringify({ repoRoot, ...selected });
function pageWindow(
  query: AgentActivityHistoryQuery,
  selected: Selection,
  context: AgentActivityContext,
): { window: HistoryWindow; cursor: Cursor | null } {
  const now = instant(context.now, "clock");
  if (typeof context.repoRoot !== "string" || !context.repoRoot)
    throw new Error("Invalid activity project");
  if (
    encodeURIComponent(JSON.stringify({ scope: scopeFor(context.repoRoot, selected) })).length >
    MAX_CURSOR_LENGTH - 1024
  )
    throw new Error("Activity history filter is too large");
  if (query.cursor === undefined) return { window: windowFor(selected, now, true), cursor: null };
  try {
    if (
      typeof query.cursor !== "string" ||
      query.cursor.length > MAX_CURSOR_LENGTH ||
      !query.cursor.startsWith(CURSOR_PREFIX)
    )
      throw new Error();
    const cursor = JSON.parse(
      decodeURIComponent(query.cursor.slice(CURSOR_PREFIX.length)),
    ) as Cursor;
    if (
      cursor.version !== 1 ||
      cursor.scope !== scopeFor(context.repoRoot, selected) ||
      typeof cursor.afterId !== "string" ||
      !cursor.afterId ||
      instant(cursor.afterAt, "cursor") !== cursor.afterAt ||
      instant(cursor.asOf, "cursor") !== cursor.asOf ||
      Date.parse(cursor.asOf) > Date.parse(now)
    )
      throw new Error();
    const window = windowFor(selected, cursor.asOf, true);
    if (
      cursor.from !== window.from ||
      cursor.to !== window.to ||
      Date.parse(cursor.afterAt) >= Date.parse(window.to)
    )
      throw new Error();
    return { window, cursor };
  } catch {
    throw new Error("Invalid or mismatched activity cursor");
  }
}

function selectedRuns(
  facts: AgentActivityFacts,
  selected: Selection,
  before: string,
  exclusive = false,
): Run[] {
  const ids = selected.agentIds === null ? null : new Set(selected.agentIds);
  const cutoff = Date.parse(before);
  return facts.runs.filter(
    (run) =>
      (!ids || ids.has(run.agentId)) &&
      Number.isFinite(at(run)) &&
      (exclusive ? at(run) < cutoff : at(run) <= cutoff),
  );
}
const inWindow = (run: Run, window: Pick<HistoryWindow, "from" | "to">) =>
  (window.from === null || at(run) >= Date.parse(window.from)) && at(run) < Date.parse(window.to);

function groupsFor(runs: readonly Run[], tasks: readonly Task[]): AgentActivityGroup[] {
  const taskMap = new Map(tasks.map((task) => [task.id, task]));
  const groups = new Map<string, Run[]>();
  for (const run of runs) {
    const id = agentActivityGroupId(run);
    const group = groups.get(id) ?? [];
    group.push(run);
    groups.set(id, group);
  }
  return [...groups]
    .map(([id, source]) => {
      const ordered = [...source].sort(byStart);
      const first = ordered[0]!,
        latestRun = ordered.at(-1)!;
      const task = latestRun.purpose === "supervision" ? undefined : taskMap.get(latestRun.taskId);
      const kind =
        latestRun.purpose === "supervision"
          ? "supervision"
          : latestRun.conversationId
            ? "conversation"
            : latestRun.taskId
              ? "task"
              : "agent_chat";
      return {
        id,
        kind,
        agentIds: [...new Set(source.map((run) => run.agentId))].sort(lexical),
        conversationId: latestRun.conversationId || null,
        task: task
          ? { id: task.id, title: task.title, status: task.status, updatedAt: task.updatedAt }
          : null,
        latestRun,
        liveRuns: ordered.filter(isAgentActivityRunLive),
        runCount: source.length,
        startedAt: new Date(at(first)).toISOString(),
        lastStartedAt: new Date(at(latestRun)).toISOString(),
      } satisfies AgentActivityGroup;
    })
    .sort(byGroup);
}
function zeros(): AgentActivityExecutionCounts {
  return {
    userRunStarts: 0,
    internalRunStarts: 0,
    userCompletedRuns: 0,
    userFailedRuns: 0,
    userCancelledRuns: 0,
    userInterruptedRuns: 0,
    userDurationMs: 0,
    userDurationCount: 0,
  };
}
function addRun(
  counts: AgentActivityExecutionCounts,
  run: Run,
  asOf: string,
): AgentActivityExecutionCounts {
  if (run.purpose === "supervision")
    return { ...counts, internalRunStarts: counts.internalRunStarts + 1 };
  const end = run.endedAt === null ? NaN : Date.parse(run.endedAt);
  const duration =
    ["done", "failed", "stopped", "interrupted"].includes(run.outcome) &&
    Number.isFinite(end) &&
    end >= at(run) &&
    end <= Date.parse(asOf)
      ? end - at(run)
      : null;
  return {
    ...counts,
    userRunStarts: counts.userRunStarts + 1,
    userCompletedRuns: counts.userCompletedRuns + Number(run.outcome === "done"),
    userFailedRuns: counts.userFailedRuns + Number(run.outcome === "failed"),
    userCancelledRuns: counts.userCancelledRuns + Number(run.outcome === "stopped"),
    userInterruptedRuns: counts.userInterruptedRuns + Number(run.outcome === "interrupted"),
    userDurationMs: counts.userDurationMs + (duration ?? 0),
    userDurationCount: counts.userDurationCount + Number(duration !== null),
  };
}
function summaryFor(
  runs: readonly Run[],
  tasks: readonly Task[],
  window: Window,
): AgentActivitySummary {
  const recent = runs.filter((run) => inWindow(run, window));
  const counts = recent.reduce((counts, run) => addRun(counts, run, window.asOf), zeros());
  const users = recent.filter((run) => run.purpose !== "supervision");
  const done = new Set(tasks.filter((task) => task.status === "done").map((task) => task.id));
  const live = runs.filter(isAgentActivityRunLive);
  const userLive = live.filter((run) => run.purpose !== "supervision");
  const latest = [...runs].sort(byStart).at(-1);
  return {
    ...counts,
    userGroups: new Set(users.map(agentActivityGroupId)).size,
    doneTasks: new Set(users.filter((run) => done.has(run.taskId)).map((run) => run.taskId)).size,
    activeRuns: userLive.length,
    queuedRuns: userLive.filter((run) => run.queued).length,
    waitingRuns: userLive.filter((run) => !run.queued && run.outcome === "waiting_human").length,
    interruptedRuns: groupsFor(runs, tasks).filter(
      (group) => group.kind !== "supervision" && group.latestRun.outcome === "interrupted",
    ).length,
    internalActiveRuns: live.length - userLive.length,
    lastStartedAt: latest ? new Date(at(latest)).toISOString() : null,
  };
}
function dayFormatter(timeZone: string): (at: number) => string {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (at) => {
    const parts = formatter.formatToParts(at);
    const part = (type: string) => parts.find((entry) => entry.type === type)!.value;
    return `${part("year")}-${part("month")}-${part("day")}`;
  };
}
function daysFor(runs: readonly Run[], window: Window, timeZone: string): AgentActivityDay[] {
  const dayOf = dayFormatter(timeZone);
  const first = Date.parse(dayOf(Date.parse(window.from)) + "T00:00:00Z");
  const last = Date.parse(dayOf(Date.parse(window.to) - 1) + "T00:00:00Z");
  const days = new Map<string, AgentActivityExecutionCounts>();
  const groups = new Map<string, Set<string>>();
  // Walk calendar ordinals, not local 24-hour instants: DST cannot duplicate a day.
  for (let ordinal = first; ordinal <= last; ordinal += DAY)
    days.set(new Date(ordinal).toISOString().slice(0, 10), zeros());
  for (const run of runs) {
    if (!inWindow(run, window)) continue;
    const day = dayOf(at(run));
    days.set(day, addRun(days.get(day) ?? zeros(), run, window.asOf));
    if (run.purpose !== "supervision") {
      const keys = groups.get(day) ?? new Set<string>();
      keys.add(agentActivityGroupId(run));
      groups.set(day, keys);
    }
  }
  return [...days].map(([day, counts]) => ({
    day,
    ...counts,
    userGroups: groups.get(day)?.size ?? 0,
  }));
}

/** Pure readback over existing facts; no counters, sessions or activity tables are stored. */
export function computeAgentActivitySnapshot(
  facts: AgentActivityFacts,
  query: AgentActivityQuery,
  context: AgentActivityContext,
): AgentActivitySnapshot {
  const selected = selection(query);
  const asOf = instant(context.now, "clock");
  if (!context.repoRoot) throw new Error("Invalid activity project");
  const window = windowFor(selected, asOf);
  const runs = selectedRuns(facts, selected, asOf);
  const allowed = selected.agentIds === null ? null : new Set(selected.agentIds);
  const ids = new Set([
    ...facts.agents.filter((agent) => !allowed || allowed.has(agent.id)).map((agent) => agent.id),
    ...runs.map((run) => run.agentId),
  ]);
  const agents = [...ids].sort(lexical).map((agentId) => {
    const own = runs.filter((run) => run.agentId === agentId);
    const allGroups = groupsFor(own, facts.tasks);
    const recent = new Set(allGroups.slice(0, 10).map((group) => group.id));
    return {
      agentId,
      groups: allGroups.filter((group) => recent.has(group.id) || group.liveRuns.length > 0),
      totalGroups: allGroups.length,
      summary: summaryFor(own, facts.tasks, window),
      days: daysFor(own, window, selected.timeZone),
    };
  });
  return {
    repoRoot: context.repoRoot,
    ...window,
    timeZone: selected.timeZone,
    agents,
    summary: summaryFor(runs, facts.tasks, window),
    days: daysFor(runs, window, selected.timeZone),
  };
}

export function computeAgentActivityHistory(
  facts: AgentActivityFacts,
  query: AgentActivityHistoryQuery,
  context: AgentActivityContext,
): AgentActivityHistoryPage {
  const selected = selection(query);
  const { window, cursor } = pageWindow(query, selected, context);
  const runs = selectedRuns(facts, selected, window.to, true).filter(
    (run) =>
      selected.purpose === "all" ||
      (selected.purpose === "supervision") === (run.purpose === "supervision"),
  );
  const visible = new Set(runs.filter((run) => inWindow(run, window)).map(agentActivityGroupId));
  const all = groupsFor(runs, facts.tasks).filter((group) => visible.has(group.id));
  let start = 0;
  if (cursor) {
    const position = all.findIndex(
      (group) => group.id === cursor.afterId && group.lastStartedAt === cursor.afterAt,
    );
    if (position < 0) throw new Error("Activity cursor no longer matches recorded groups");
    start = position + 1;
  }
  const groups = all.slice(start, start + selected.limit);
  const last = groups.at(-1);
  const nextCursor =
    last && start + groups.length < all.length
      ? CURSOR_PREFIX +
        encodeURIComponent(
          JSON.stringify({
            version: 1,
            scope: scopeFor(context.repoRoot, selected),
            ...window,
            afterAt: last.lastStartedAt,
            afterId: last.id,
          } satisfies Cursor),
        )
      : null;
  if (nextCursor !== null && nextCursor.length > MAX_CURSOR_LENGTH)
    throw new Error("Activity history cursor is too large");
  return { repoRoot: context.repoRoot, ...window, timeZone: selected.timeZone, groups, nextCursor };
}
