import type { Language, Project, Task, WorkDependency } from "./objects.js";

export interface DependencyNode {
  readonly id: string;
  readonly title: string;
  readonly state: string;
  readonly dependsOn?: readonly string[];
  readonly checks?: readonly { readonly status: string }[];
  readonly revision: string;
}

/** Resolve the whole prerequisite chain; cancellation and missing work never count as success. */
export function projectDependencies(
  ids: readonly string[],
  nodes: Pick<ReadonlyMap<string, DependencyNode>, "get">,
): WorkDependency[] {
  const found = new Map<string, WorkDependency>();
  const visit = (id: string) => {
    if (found.has(id)) return;
    const node = nodes.get(id);
    found.set(id, {
      id,
      title: node?.title ?? id,
      state: node?.state ?? "missing",
      fulfilled: node?.state === "done" && (node.checks ?? []).every((c) => c.status === "passed"),
      revision: node?.revision ?? "missing",
    });
    for (const predecessor of node?.dependsOn ?? []) visit(predecessor);
  };
  ids.forEach(visit);
  return [...found.values()];
}

export function assertTaskDependencies(task: Task, language: Language = "zh"): void {
  const known = new Set(task.dependencies?.map((d) => d.id));
  const missing = (task.dependsOn ?? []).filter((id) => !known.has(id));
  const blocked = [
    ...(task.dependencies ?? []).filter((d) => !d.fulfilled).map((d) => d.title),
    ...missing,
  ];
  if (blocked.length)
    throw new Error(
      language === "en"
        ? `Prerequisites are not complete: ${blocked.join(", ")}`
        : `前置工作尚未完成：${blocked.join("、")}`,
    );
}

/** Bind execution/review to meaningful inputs, not a cached UI state or a changing activity time. */
export function taskExecutionBasis(task: Task, project: Project): string {
  return JSON.stringify({
    id: task.id,
    title: task.title,
    goal: task.goal ?? "",
    acceptance: task.acceptance,
    areaId: task.areaId,
    parentId: task.parentId,
    inputRevision: task.inputRevision ?? "",
    dependencies: [...(task.dependencies ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    checks: project.checks,
    baseBranch: project.baseBranch ?? "",
    mergeStrategy: project.mergeStrategy ?? "merge",
  });
}

export function staleExecutionMessage(language: Language = "zh"): string {
  return language === "en"
    ? "The task, prerequisites or checks changed. Run it again before merging."
    : "任务、前置结果或检查设置已变化，请重新执行并检查后再合并。";
}
