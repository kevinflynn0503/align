import type { BoardEntry } from "../../store.js";

interface Branch {
  taskId: string;
  lane: number;
  start: number;
  end: number;
  completed: boolean;
}

/** Lay out observed intervals in chronological order, independent of display direction.
 * Extra concurrent tasks stay on the trunk rather than sharing another task's line. */
export function timeline(entries: readonly BoardEntry[], compact: boolean) {
  const sorted = entries.toSorted((a, b) => a.seq - b.seq);
  const live = new Map<string, Branch>();
  const branches: Branch[] = [];
  if (!compact)
    sorted.forEach((entry, index) => {
      const taskId = entry.taskId;
      if (!taskId) return;
      let branch = live.get(taskId);
      if (!branch && entry.kind === "handoff" && entry.transition?.to) {
        branch = { taskId, lane: 0, start: index, end: index, completed: false };
        branches.push(branch);
        live.set(taskId, branch);
      }
      if (!branch) return;
      branch.end = index;
      if (entry.kind === "completed") {
        branch.completed = true;
        live.delete(taskId);
      }
    });
  const ends = [-1, -1, -1];
  const rows = sorted.map((entry) => ({ entry, lines: [] as Branch[], lane: 0 }));
  for (const branch of branches) {
    const free = ends.findIndex((end) => end < branch.start);
    if (free < 0) continue;
    branch.lane = free + 1;
    ends[free] = branch.end;
    for (let i = branch.start; i <= branch.end; i++) {
      const row = rows[i]!;
      row.lines.push(branch);
      if (row.entry.taskId === branch.taskId) row.lane = branch.lane;
    }
  }
  return { rows, lanes: ends.filter((end) => end >= 0).length };
}
