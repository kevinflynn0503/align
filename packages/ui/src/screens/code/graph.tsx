import { useMemo } from "react";

import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import type { CodeBranch, CodeCommit } from "../../store.js";

import { buildCommitGraph, type GraphRow, type TrackSegment } from "./graph-layout.js";

const laneStep = 18;
const laneX = (lane: number) => 16 + lane * laneStep;

/** Long-lived tracks stay vertical. A fan opens its outer parents first, so
 * its inner parents do not sit on the same horizontal line. A tiny underpass
 * distinguishes crossing an unrelated track from joining a parent. */
function elbow(segment: TrackSegment, row: GraphRow, top: number, bottom: number) {
  const from = laneX(segment.from);
  const to = laneX(segment.to);
  if (from === to) return `M ${from} ${top} V ${bottom}`;
  const direction = Math.sign(to - from);
  const fan = row.segments
    .filter((part) => Math.sign(part.to - part.from) === direction)
    .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from));
  const interval = (bottom - top) / (fan.length + 1);
  const middle = top + interval * (fan.indexOf(segment) + 1);
  const radius = Math.min(5, interval / 2);
  const crossings = row.segments
    .filter(
      (part) =>
        part.origin === null &&
        part.from === part.to &&
        part.from > Math.min(segment.from, segment.to) &&
        part.from < Math.max(segment.from, segment.to),
    )
    .map((part) => laneX(part.from))
    .sort((a, b) => direction * (a - b));
  let path = `M ${from} ${top} V ${middle - radius} Q ${from} ${middle} ${from + direction * radius} ${middle}`;
  for (const crossing of crossings)
    path += ` H ${crossing - direction * 2.5} M ${crossing + direction * 2.5} ${middle}`;
  return `${path} H ${to - direction * radius} Q ${to} ${middle} ${to} ${middle + radius} V ${bottom}`;
}

export function CommitGraph({
  commits,
  branches,
  primaryHead,
  selected,
  onSelect,
}: {
  commits: readonly CodeCommit[];
  branches: readonly CodeBranch[];
  primaryHead: string | null;
  selected: string | null;
  onSelect: (hash: string) => void;
}) {
  const graph = useMemo(
    () => buildCommitGraph(commits, branches, primaryHead),
    [commits, branches, primaryHead],
  );
  // Ref aliases never reserve space. Keep active tracks evenly spaced; a
  // wider DAG scrolls with its commit rows instead of squeezing lanes away.
  const width = 32 + (graph.columns - 1) * laneStep;
  const tail = graph.boundary.length ? 16 : 0;
  const paths = graph.rows.map((row, index) =>
    row.segments
      .map((segment) =>
        elbow(
          segment,
          row,
          index * 32 + 16,
          index === graph.rows.length - 1 ? commits.length * 32 + 8 : (index + 1) * 32 + 16,
        ),
      )
      .join(" "),
  );
  return (
    <div className="relative min-w-0" style={{ minWidth: width + 168, paddingBottom: tail }}>
      <svg
        aria-hidden
        className="pointer-events-none absolute left-0 top-0 block max-w-none"
        preserveAspectRatio="none"
        style={{ width, height: `calc(${commits.length} * var(--row) + ${tail}px)` }}
        viewBox={`0 0 ${width} ${commits.length * 32 + tail}`}
      >
        {/* One compound stroke avoids darkening shared child/parent trunks. */}
        <g
          fill="none"
          stroke="var(--text-4)"
          strokeWidth={1.25}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={paths.slice(0, -1).join(" ")} />
          <path d={paths.at(-1)} strokeDasharray="2 3" />
          {graph.boundary.map((parent) => (
            <path
              key={parent.hash}
              d={`M ${laneX(parent.lane) - 2.5} ${commits.length * 32 + 5.5} l 2.5 2.5 l 2.5 -2.5`}
            />
          ))}
        </g>
        {graph.rows.map((row, index) => (
          <circle
            key={row.hash}
            cx={laneX(row.lane)}
            cy={index * 32 + 16}
            r={2.5}
            fill={row.hash === selected ? "var(--purple)" : "var(--text-2)"}
          />
        ))}
      </svg>
      <div role="list" aria-label={msg("提交历史")} className="min-w-0">
        {commits.map((commit) => {
          const refs = branches.filter((branch) => branch.hash === commit.hash);
          return (
            <div role="listitem" key={commit.hash}>
              <button
                type="button"
                aria-label={`${commit.subject} · ${commit.hash.slice(0, 7)}`}
                aria-pressed={selected === commit.hash}
                onClick={() => onSelect(commit.hash)}
                className={cn(
                  "flex h-[var(--row)] w-full min-w-0 cursor-pointer items-center gap-2 pr-3 text-left text-[12px] transition-colors",
                  selected === commit.hash ? "bg-purple-bg" : "hover:bg-hover",
                )}
                style={{ paddingLeft: width }}
                title={`${commit.subject}\n${commit.author} · ${commit.at}\n${commit.hash}${refs.length ? `\n${refs.map((ref) => ref.name).join(", ")}` : ""}`}
              >
                <span className="min-w-0 flex-1 truncate">{commit.subject}</span>
                <span className="min-w-0 w-[48px] shrink-0 truncate font-mono text-[10px] text-text-3">
                  {commit.hash.slice(0, 7)}
                </span>
              </button>
            </div>
          );
        })}
      </div>
      {graph.boundary.length > 0 && (
        <span className="sr-only">{msg("还有 {0} 个更早的父提交", graph.boundary.length)}</span>
      )}
    </div>
  );
}
