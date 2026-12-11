import type { TimelineEvent } from "@align/contracts";

import { isTerminal } from "./execution.js";
import type { Bus, MockState } from "./state.js";

/**
 * The event bus and the persisted snapshot are intentionally subscribed/read
 * in that order. An event can therefore be present in both the replay
 * snapshot and the live queue. Drop only the overlapping suffix/prefix; any
 * event appended after the snapshot stays in the queue.
 */
function discardReplayed(queue: TimelineEvent[], history: readonly TimelineEvent[]): void {
  const max = Math.min(queue.length, history.length);
  for (let overlap = max; overlap > 0; overlap--) {
    const start = history.length - overlap;
    let same = true;
    for (let index = 0; index < overlap; index++) {
      if (JSON.stringify(queue[index]) !== JSON.stringify(history[start + index])) {
        same = false;
        break;
      }
    }
    if (same) {
      queue.splice(0, overlap);
      return;
    }
  }
}

/*
 * Reading a Run's events, the same way the real Host does (32 §10.4): the
 * recorded history first, then the bus while the Run is still alive, until a
 * status event says it is over.
 */

export async function* runStream(
  state: MockState,
  bus: Bus,
  runId: string,
): AsyncIterable<TimelineEvent> {
  // Subscribe before the snapshot, in the same synchronous step, so nothing
  // pushed while the reader is suspended mid-replay falls between the two.
  const queue: TimelineEvent[] = [];
  let wake: (() => void) | null = null;
  const off = bus.onEvent((id, event) => {
    if (id !== runId) return;
    queue.push(event);
    wake?.();
  });
  const history = [...(state.events.get(runId) ?? [])];
  const run = state.runs.get(runId);
  const live = Boolean(run && !isTerminal(run));
  try {
    for (const e of history) yield e;
    // A push may have landed between subscription and the history snapshot;
    // it was already yielded above and must not appear a second time.
    discardReplayed(queue, history);
    if (!live) return;
    while (true) {
      while (queue.length) {
        const e = queue.shift()!;
        yield e;
        if (e.kind === "status" && e.outcome !== "running" && e.outcome !== "waiting_human") return;
      }
      await new Promise<void>((r) => (wake = r));
      wake = null;
    }
  } finally {
    off();
  }
}

/** Every event of every Run of one Task, oldest first. */
export function taskTimeline(
  state: MockState,
  taskId: string,
): readonly (TimelineEvent & { runId: string })[] {
  const out: (TimelineEvent & { runId: string })[] = [];
  for (const run of state.runs.values()) {
    if (run.taskId !== taskId) continue;
    for (const e of state.events.get(run.id) ?? []) out.push({ ...e, runId: run.id });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
