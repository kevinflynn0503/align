import { assertTaskDependencies, projectDependencies, taskExecutionBasis } from "@align/contracts";
import type { Area, Task } from "@align/contracts";
import type { MockState } from "./state.js";

export function withDependencies<T extends Area | Task>(state: MockState, work: T): T {
  const records = [...state.areas.values(), ...state.tasks.values()];
  return {
    ...work,
    dependencies: projectDependencies(
      work.dependsOn ?? [],
      new Map(
        records.map((node) => [
          node.id,
          {
            id: node.id,
            title: node.title,
            state: node.workState ?? ("status" in node ? node.status : ""),
            dependsOn: node.dependsOn ?? [],
            checks: node.result?.checks ?? [],
            revision: JSON.stringify({ ...node, updatedAt: undefined, dependencies: undefined }),
          },
        ]),
      ),
    ),
  };
}

export function executableTask(state: MockState, id: string): Task {
  const task = state.tasks.get(id);
  if (!task) throw new Error(`Unknown task: ${id}`);
  const current = withDependencies(state, task);
  assertTaskDependencies(current, state.project?.language);
  return current;
}

export function executionBasis(state: MockState, task: Task): string {
  return state.project ? taskExecutionBasis(task, state.project) : "";
}
