import type { Run, TimelineEvent } from "@align/contracts";

import type { RunStore } from "./run-store.js";

/** Remove events observed both in the history snapshot and the live queue. */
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
 * Reading a Run's events (docs/product/32 §10.4): the stored history first,
 * then — while the Run is still alive — whatever the Engine appends, until a
 * status event says it is over.
 */

export async function* runStream(
  store: RunStore,
  isLive: (run: Run) => boolean,
  runId: string,
): AsyncIterable<TimelineEvent> {
  // Subscribe before the snapshot, in the same synchronous step: an event
  // pushed while the reader is suspended between two replayed events then
  // lands in the queue instead of falling between the history and the tail.
  const queue: TimelineEvent[] = [];
  let wake: (() => void) | null = null;
  const off = store.onEvent((id, event) => {
    if (id !== runId) return;
    queue.push(event);
    wake?.();
  });
  const history = store.history(runId);
  const run = store.runs.get(runId);
  const live = Boolean(run && isLive(run));
  try {
    for (const e of history) yield e;
    // An event can be delivered to the listener before the snapshot is read;
    // it is already part of `history` and should not be yielded twice.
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
export async function taskTimeline(
  store: RunStore,
  taskId: string,
): Promise<readonly (TimelineEvent & { runId: string })[]> {
  return store.taskHistory(taskId).sort((a, b) => a.at.localeCompare(b.at));
}
