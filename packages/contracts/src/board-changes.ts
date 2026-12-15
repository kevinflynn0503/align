import { sameAssignee } from "./assignment.js";
import type { BoardPostInput, BoardTransition } from "./board.js";
import type { Area, Project, Task } from "./objects.js";
import { areaChain, effectiveAssignment } from "./rules.js";
import { workPhase } from "./work-states.js";

export interface BoardTaskChange {
  readonly transition: BoardTransition;
  readonly post: Omit<BoardPostInput, "kind"> & { readonly kind: "handoff" | "completed" };
}

/** Project task writes into the channel's event log. Commands cannot supply a transition. */
export function boardTaskChanges(
  before: Task | undefined,
  task: Task,
  areas: readonly Area[],
  project: Project | null,
): BoardTaskChange[] {
  const types = project?.workTypes;
  const done = (t: Task) =>
    t.workState
      ? workPhase(
          types?.find((type) => type.id === t.workType),
          t.workState,
        ) === "done"
      : t.status === "done";
  const from = before ? effectiveAssignment(before, areas) : null;
  const to = effectiveAssignment(task, areas);
  const assigned = !!to && !sameAssignee(from, to);
  const completed = done(task) && (!before || !done(before));
  if (!assigned && !completed) return [];
  const channel = areaChain(areas, task.areaId).find(
    (a) => types?.find((t) => t.id === a.workType)?.role !== "project",
  );
  const result: BoardTaskChange[] = [];
  const push = (kind: BoardTaskChange["post"]["kind"], summary: string) => {
    result.push({
      transition: { from, to, parentTaskId: task.parentId },
      post: {
        scopeType: "channel",
        scopeId: channel?.id ?? task.areaId,
        taskId: task.id,
        kind,
        summary,
        authorAgentId: to?.kind === "agent" ? to.id : null,
      },
    });
  };
  if (assigned) push("handoff", task.title);
  if (completed) push("completed", task.result?.summary.trim().slice(0, 300) || task.title);
  return result;
}
