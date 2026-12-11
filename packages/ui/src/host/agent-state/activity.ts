// Derived from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7,
// packages/core/agents/use-agent-activity.ts. Copyright retained in third_party/multica.
// Align: pure DTO input, no React/network/auth; explicit Host calendar timezone,
// calendar ordinals across DST, and unknown creation age/duration remain null.

export const ACTIVITY_DAYS = 30;
const DAY_MS = 86_400_000;

export interface ActivityBucket {
  readonly day: string;
  readonly total: number;
  readonly failed: number;
  readonly completed: number;
  readonly cancelled: number;
  readonly durationMs: number;
  readonly durationCount: number;
}

export interface ActivityBucketInput extends ActivityBucket {
  readonly agentId: string;
}

export interface AgentActivity {
  readonly buckets: readonly ActivityBucket[];
  readonly daysSinceCreated: null;
  readonly avgDurationMs: number | null;
  readonly timeZone: string;
}

export interface ActivityWindowSummary {
  readonly buckets: readonly ActivityBucket[];
  readonly totalRuns: number;
  readonly totalFailed: number;
  readonly totalCompleted: number;
  readonly totalCancelled: number;
  readonly successRate: number | null;
  readonly avgDurationMs: number | null;
  readonly windowDays: number;
}

/** A Host day key is already in timeZone; never reinterpret it as UTC midnight. */
export function calendarDayOrdinal(value: string | number, timeZone: string): number | null {
  let year: number, month: number, day: number;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    [year, month, day] = value.split("-").map(Number) as [number, number, number];
  } else {
    const timestamp = typeof value === "number" ? value : Date.parse(value);
    if (!Number.isFinite(timestamp)) return null;
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(timestamp);
    const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
    year = part("year");
    month = part("month");
    day = part("day");
  }
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return timestamp / DAY_MS;
}

export function deriveAgentActivity(
  buckets: readonly Omit<ActivityBucketInput, "agentId">[],
  now: number,
  timeZone = "UTC",
): AgentActivity {
  const today = calendarDayOrdinal(now, timeZone);
  if (today === null) throw new Error("Invalid activity snapshot time");
  const series: ActivityBucket[] = Array.from({ length: ACTIVITY_DAYS }, (_, index) => ({
    day: new Date((today - ACTIVITY_DAYS + 1 + index) * DAY_MS).toISOString().slice(0, 10),
    total: 0,
    failed: 0,
    completed: 0,
    cancelled: 0,
    durationMs: 0,
    durationCount: 0,
  }));
  for (const bucket of buckets) {
    const ordinal = calendarDayOrdinal(bucket.day, timeZone);
    if (ordinal === null) continue;
    const slot = ordinal - today + ACTIVITY_DAYS - 1;
    if (slot < 0 || slot >= ACTIVITY_DAYS) continue;
    const current = series[slot]!;
    series[slot] = {
      day: current.day,
      total: current.total + bucket.total,
      failed: current.failed + bucket.failed,
      completed: current.completed + bucket.completed,
      cancelled: current.cancelled + bucket.cancelled,
      durationMs: current.durationMs + bucket.durationMs,
      durationCount: current.durationCount + bucket.durationCount,
    };
  }
  const duration = series.reduce(
    (sum, bucket) => ({
      ms: sum.ms + bucket.durationMs,
      count: sum.count + bucket.durationCount,
    }),
    { ms: 0, count: 0 },
  );
  return {
    buckets: series,
    daysSinceCreated: null,
    timeZone,
    avgDurationMs: duration.count > 0 ? Math.round(duration.ms / duration.count) : null,
  };
}

export function buildActivityMap(
  agents: readonly { readonly id: string }[],
  buckets: readonly ActivityBucketInput[],
  now: number,
  timeZone = "UTC",
): Map<string, AgentActivity> {
  const grouped = new Map<string, ActivityBucketInput[]>();
  for (const bucket of buckets) {
    const group = grouped.get(bucket.agentId);
    if (group) group.push(bucket);
    else grouped.set(bucket.agentId, [bucket]);
  }
  return new Map(
    agents.map((agent) => [
      agent.id,
      deriveAgentActivity(grouped.get(agent.id) ?? [], now, timeZone),
    ]),
  );
}

export function summarizeActivityWindow(
  activity: AgentActivity | undefined,
  windowDays: number,
): ActivityWindowSummary {
  const safeWindow = Math.min(
    Math.max(0, Math.trunc(Number.isFinite(windowDays) ? windowDays : 0)),
    activity?.buckets.length ?? 0,
  );
  const buckets = safeWindow === 0 ? [] : activity!.buckets.slice(-safeWindow);
  const totals = buckets.reduce(
    (sum, bucket) => ({
      totalRuns: sum.totalRuns + bucket.total,
      totalFailed: sum.totalFailed + bucket.failed,
      totalCompleted: sum.totalCompleted + bucket.completed,
      totalCancelled: sum.totalCancelled + bucket.cancelled,
      durationMs: sum.durationMs + bucket.durationMs,
      durationCount: sum.durationCount + bucket.durationCount,
    }),
    {
      totalRuns: 0,
      totalFailed: 0,
      totalCompleted: 0,
      totalCancelled: 0,
      durationMs: 0,
      durationCount: 0,
    },
  );
  const outcomes = totals.totalCompleted + totals.totalFailed;
  return {
    buckets,
    totalRuns: totals.totalRuns,
    totalFailed: totals.totalFailed,
    totalCompleted: totals.totalCompleted,
    totalCancelled: totals.totalCancelled,
    successRate: outcomes > 0 ? Math.round((totals.totalCompleted / outcomes) * 100) : null,
    avgDurationMs:
      totals.durationCount > 0 ? Math.round(totals.durationMs / totals.durationCount) : null,
    windowDays: safeWindow,
  };
}
