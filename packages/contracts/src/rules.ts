import type { WorkAssignee } from "./assignment.js";
import type { Agent, Area, ContextResource, Run, Task } from "./objects.js";

/** Root-first chain of Areas from the project root down to `areaId`. */
export function areaChain(areas: readonly Area[], areaId: string): Area[] {
  const byId = new Map(areas.map((a) => [a.id, a]));
  const chain: Area[] = [];
  let current = byId.get(areaId);
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return chain;
}

/** Existing archived-Agent inheritance is retained; explicit retired assignments never fall through. */
function usable(
  assignment: WorkAssignee | null | undefined,
  roster?: readonly Pick<Agent, "id" | "archived">[],
): WorkAssignee | null {
  if (!assignment) return null;
  if (assignment.kind !== "agent" || !roster) return assignment;
  return roster.some((a) => a.id === assignment.id && !a.archived) ? assignment : null;
}
export function effectiveAssignment(
  task: Pick<Task, "assignee" | "areaId">,
  areas: readonly Area[],
  agents?: readonly Pick<Agent, "id" | "archived">[],
): WorkAssignee | null {
  return usable(task.assignee, agents) ?? effectiveAreaAssignment(areas, task.areaId, agents);
}
export function effectiveAreaAssignment(
  areas: readonly Area[],
  areaId: string,
  agents?: readonly Pick<Agent, "id" | "archived">[],
): WorkAssignee | null {
  const chain = areaChain(areas, areaId);
  for (let i = chain.length - 1; i >= 0; i--) {
    const area = chain[i]!;
    const owner = usable(area.owner, agents);
    if (owner) return owner;
  }
  return null;
}

/** Registered node documents, root first; a repeated reference keeps its deepest position. */
export function contextFilesFor(areas: readonly Area[], areaId: string): string[] {
  const registered: string[] = [];
  for (const doc of areaChain(areas, areaId).flatMap((area) => area.docs)) {
    const seen = registered.indexOf(doc);
    if (seen >= 0) registered.splice(seen, 1);
    registered.push(doc);
  }
  return registered;
}

/** Project views reference each registered file once; no implicit per-Area directory exists. */
export function contextResourcesForAreas(
  areas: readonly Area[],
  language: "zh" | "en" = "zh",
): ContextResource[] {
  const suffix =
    language === "en"
      ? { decisions: "Decisions", notes: "Notes" }
      : { decisions: "决策", notes: "备忘" };
  const resources = new Map<string, ContextResource>();
  for (const area of areas)
    for (const path of area.docs)
      if (!resources.has(path))
        resources.set(path, {
          id: path,
          title: path.startsWith(".work/modules/")
            ? area.title
            : path.startsWith(".work/decisions/")
              ? `${area.title} · ${suffix.decisions}`
              : path.startsWith(".work/notes/")
                ? `${area.title} · ${suffix.notes}`
                : (path.split("/").at(-1) ?? path),
          path,
          kind: "document",
          ownerId: area.id,
          state: "reference",
        });
  return [...resources.values()];
}

/** Latest Run for a Task, by start time. */
export function latestRun(runs: readonly Run[], taskId: string): Run | undefined {
  let best: Run | undefined;
  for (const run of runs) {
    if (run.taskId !== taskId) continue;
    if (!best || run.startedAt > best.startedAt) best = run;
  }
  return best;
}
