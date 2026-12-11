import type { ContextHealthReport, ContextResource, ContextStatus } from "./objects.js";

export const CONTEXT_STATUSES: readonly ContextStatus[] = ["draft", "adopted", "archived"];
/** Adopted entries one channel may carry before the curator is asked to tidy up. */
export const CONTEXT_CHANNEL_BUDGET = 7;
/** Days after which an adopted entry's `verifiedAt` counts as stale. */
export const CONTEXT_VERIFY_DAYS = 30;

export const contextStatusOf = (resource: Pick<ContextResource, "status">): ContextStatus =>
  resource.status ?? "adopted";

/** `YYYY-MM-DD` that names a real day, or null. */
export function isoDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime()))
    return value.toISOString().slice(0, 10);
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value) ? value : null;
}

/**
 * The inputs are plain data so the real Host (reading `.work/`) and the mock
 * run the same rules. `channelOf` maps an owner node to the channel that
 * carries the budget; `null` means the project itself.
 */
export function contextHealth(input: {
  readonly resources: readonly ContextResource[];
  readonly nodeIds: ReadonlySet<string>;
  readonly channelOf: (ownerId: string | null) => string | null;
  readonly fileExists: (path: string) => boolean;
  readonly today: string;
  readonly invalid?: readonly string[];
}): ContextHealthReport {
  const live = input.resources.filter((r) => contextStatusOf(r) !== "archived");
  const duplicates: ContextHealthReport["duplicates"][number][] = [];
  for (const by of ["path", "title"] as const) {
    const groups = new Map<string, string[]>();
    for (const r of live) groups.set(r[by], [...(groups.get(r[by]) ?? []), r.id]);
    for (const [value, ids] of groups) if (ids.length > 1) duplicates.push({ by, value, ids });
  }
  const perChannel = new Map<string, number>();
  for (const r of live)
    if (contextStatusOf(r) === "adopted" && r.kind !== "feedback") {
      const channelId = input.channelOf(r.ownerId) ?? "project";
      perChannel.set(channelId, (perChannel.get(channelId) ?? 0) + 1);
    }
  const cutoff = new Date(`${input.today}T00:00:00Z`).getTime() - CONTEXT_VERIFY_DAYS * 86_400_000;
  return {
    missingFiles: live
      .filter((r) => !input.fileExists(r.path))
      .map((r) => ({ id: r.id, path: r.path })),
    missingOwners: live
      .filter((r) => r.ownerId && !input.nodeIds.has(r.ownerId))
      .map((r) => ({ id: r.id, owner: r.ownerId! })),
    duplicates,
    overBudget: [...perChannel]
      .filter(([, adopted]) => adopted > CONTEXT_CHANNEL_BUDGET)
      .map(([channelId, adopted]) => ({ channelId, adopted, limit: CONTEXT_CHANNEL_BUDGET })),
    unverified: live
      .filter(
        (r) =>
          contextStatusOf(r) === "adopted" &&
          r.kind !== "feedback" &&
          r.navigation !== false &&
          (!r.verifiedAt || new Date(`${r.verifiedAt}T00:00:00Z`).getTime() < cutoff),
      )
      .map((r) => ({ id: r.id, verifiedAt: r.verifiedAt ?? null })),
    invalid: input.invalid ?? [],
  };
}
