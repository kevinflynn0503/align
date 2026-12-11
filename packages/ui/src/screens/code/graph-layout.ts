import type { CodeBranch, CodeCommit } from "../../store.js";

/** One segment between consecutive commit rows. `origin` starts an actual
 * child→parent relation; null continues a pending parent through this row. */
export interface TrackSegment {
  from: number;
  to: number;
  target: string;
  origin: string | null;
  primary: boolean;
}
export interface GraphRow {
  hash: string;
  lane: number;
  primary: boolean;
  segments: TrackSegment[];
}
export interface GraphBoundary {
  hash: string;
  lane: number;
  primary: boolean;
}

/**
 * Advance the pending parents one topological row at a time. A lane belongs
 * to a pending commit, not to a named ref. Consuming it frees the slot; the
 * first parent reuses it unless that parent already has a track. New heads
 * and extra parents take free slots, so repeated forks share the same space.
 * Every bend spans exactly one row. No edge skips over intermediate rows.
 */
export function buildCommitGraph(
  commits: readonly CodeCommit[],
  branches: readonly CodeBranch[],
  primaryHead: string | null = branches.find((branch) => branch.current)?.hash ?? null,
) {
  const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
  const primary = new Set<string>();
  let ancestor: string | undefined | null = primaryHead;
  while (ancestor && !primary.has(ancestor)) {
    primary.add(ancestor);
    ancestor = byHash.get(ancestor)?.parents[0];
  }
  let active: (string | null)[] = [];
  let columns = 1;
  const rows: GraphRow[] = [];
  const claim = (tracks: (string | null)[], hash: string) => {
    const free = tracks.indexOf(null);
    const lane = free < 0 ? tracks.length : free;
    tracks[lane] = hash;
    return lane;
  };
  for (const commit of commits) {
    let lane = active.indexOf(commit.hash);
    if (lane < 0) lane = claim(active, commit.hash);
    const after = active.slice();
    after[lane] = null;
    const parents = [...new Set(commit.parents)];
    for (const [index, parent] of parents.entries()) {
      if (after.includes(parent)) continue;
      if (index === 0) after[lane] = parent;
      else claim(after, parent);
    }
    const segments: TrackSegment[] = [];
    active.forEach((target, from) => {
      if (target && target !== commit.hash)
        segments.push({
          from,
          to: after.indexOf(target),
          target,
          origin: null,
          primary: primary.has(target),
        });
    });
    for (const target of parents)
      segments.push({
        from: lane,
        to: after.indexOf(target),
        target,
        origin: commit.hash,
        primary: primary.has(commit.hash) && primary.has(target),
      });
    columns = Math.max(columns, active.length, after.length);
    rows.push({ hash: commit.hash, lane, primary: primary.has(commit.hash), segments });
    while (after.length && after.at(-1) === null) after.pop();
    active = after;
  }
  const boundary: GraphBoundary[] = active.flatMap((hash, lane) =>
    hash ? [{ hash, lane, primary: primary.has(hash) }] : [],
  );
  return { rows, columns, boundary };
}
