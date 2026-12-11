import type { Run, Task } from "@align/contracts";
import { latestRun } from "@align/contracts";

import type { RunStore } from "./run-store.js";

/** How a Task follows the Runs on it; the writes go through the caller's `patch`. */

type Patch = (id: string, patch: { status: Task["status"] }) => Promise<unknown>;
interface TaskSource {
  readTasks(): Promise<readonly Task[]>;
}

/** The two task statuses a live Run owns; anything else is the person's or the Engine's. */
function statusFor(outcome: Run["outcome"]): Task["status"] | null {
  if (outcome === "waiting_human") return "waiting";
  return outcome === "running" ? "running" : null;
}

/**
 * A Run parked on a question or permission shows up on its Task as "waiting";
 * when the Run resumes the Task is "running" again. Only those two statuses
 * follow a Run, so a Task somebody moved by hand is left alone.
 */
export function syncTaskStatus(
  store: RunStore,
  files: TaskSource,
  ids: readonly string[],
  patch: Patch,
): void {
  for (const id of ids) {
    const run = store.runs.get(id);
    if (!run?.taskId) continue;
    const wanted = statusFor(run.outcome);
    if (!wanted) continue;
    // A project closed or removed while a Run was still settling has nothing
    // left to patch; the Run's own record already says what happened.
    void files
      .readTasks()
      .then((tasks) => {
        const task = tasks.find((t) => t.id === run.taskId);
        if (!task || task.status === wanted) return;
        if (task.status !== "running" && task.status !== "waiting") return;
        return patch(task.id, { status: wanted });
      })
      .catch(() => undefined);
  }
}

/**
 * What the Runs of the previous Host generation leave their Tasks on (32 §4.5):
 * a Run the restart cut short is `interrupted` and its Task stays `running`
 * until somebody resumes or re-dispatches it; a Run that was stopped outright
 * hands its Task back to `todo`.
 */
export async function settleInterruptedTasks(
  store: RunStore,
  files: TaskSource,
  patch: Patch,
): Promise<void> {
  const runs = [...store.runs.values()];
  for (const task of await files.readTasks()) {
    const run = latestRun(runs, task.id);
    if (!run || (run.outcome !== "stopped" && run.outcome !== "interrupted")) continue;
    if (task.status !== "running" && task.status !== "waiting") continue;
    const wanted = run.outcome === "interrupted" ? "running" : "todo";
    if (task.status !== wanted) await patch(task.id, { status: wanted });
  }
}
