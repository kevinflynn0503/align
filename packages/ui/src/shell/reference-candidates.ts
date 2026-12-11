import { useMemo } from "react";

import type { TaskStatus } from "../data/model.js";
import { msg } from "../lib/i18n.js";
import { useFileContentQuery, useStore, workType } from "../store.js";

/*
 * The one list of things a person can `@` in the app: channels, registered
 * documents and canvases, feedback items, files, memories, apps and tasks.
 * The `@` button, the inline `@word` popover in composers and quick-add rows,
 * and the `@` inside a Markdown body all read it from here, so a reference
 * means the same thing — and opens the same place — wherever it was typed.
 */

export type CandidateKind = "channel" | "doc" | "feedback" | "file" | "memory" | "app" | "task";

export interface Candidate {
  /** What lands in plain text: `@#channel`, `@path`, `@feedback:id`, `@memory:id`, `@app:id`, `@task`. */
  ref: string;
  /** What lands as a Markdown link target: a repo path for documents and files, `ref` otherwise. */
  href: string;
  label: string;
  kind: CandidateKind;
  status?: TaskStatus;
}

export const CANDIDATE_KINDS: readonly CandidateKind[] = [
  "channel",
  "doc",
  "feedback",
  "file",
  "memory",
  "app",
  "task",
];

export function candidateKindLabel(kind: CandidateKind): string {
  switch (kind) {
    case "channel":
      return msg("频道");
    case "doc":
      return msg("文档");
    case "feedback":
      return msg("反馈");
    case "file":
      return msg("文件");
    case "memory":
      return msg("记忆");
    case "app":
      return msg("应用");
    case "task":
      return msg("任务");
  }
}

/** A typed prefix narrows the list to one kind: `#`, `doc:`, `feedback:`, `memory:`, `app:`. */
const PREFIXES: readonly [string, CandidateKind][] = [
  ["#", "channel"],
  ["doc:", "doc"],
  ["feedback:", "feedback"],
  ["memory:", "memory"],
  ["app:", "app"],
];

interface FeedbackItem {
  id: string;
  title: string;
}

/** The items of an `align-feedback/v1` collection; anything unreadable is no items. */
export function feedbackItems(raw: string | undefined): FeedbackItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { items?: unknown };
    if (!Array.isArray(parsed.items)) return [];
    return parsed.items.flatMap((item: unknown) => {
      const record = item as { id?: unknown; title?: unknown };
      return typeof record.id === "string"
        ? [{ id: record.id, title: typeof record.title === "string" ? record.title : record.id }]
        : [];
    });
  } catch {
    return [];
  }
}

const LIMITS: Record<CandidateKind, number> = {
  channel: 4,
  doc: 5,
  feedback: 4,
  file: 4,
  memory: 3,
  app: 3,
  task: 4,
};

/**
 * Candidates matching `query`, the current node's own channel, documents and
 * feedback first. `enabled` false skips reading the feedback collection while
 * nothing is being looked up.
 */
export function useReferenceCandidates({
  node,
  query,
  enabled = true,
  limit = 1,
}: {
  node?: string | undefined;
  query: string;
  enabled?: boolean;
  /** Multiplies each kind's default count; the `@` button shows a little more. */
  limit?: number;
}): Candidate[] {
  const s = useStore();
  const feedbackResource = s.contextResources.find((r) => r.kind === "feedback");
  const feedback = useFileContentQuery(enabled && feedbackResource ? feedbackResource.path : null);

  const channels = useMemo(() => {
    const types = s.project?.workTypes;
    const roots = s.nodes.filter(
      (n) => n.parent === null && workType(types, n.workType)?.role === "project",
    );
    const all =
      roots.length > 0
        ? s.nodes.filter(
            (n) =>
              n.parent !== null &&
              roots.some((r) => r.id === n.parent) &&
              workType(types, n.workType)?.role !== "project",
          )
        : s.nodes.filter((n) => n.parent === null);
    const near = new Set<string>();
    for (let id = node ?? null; id && !near.has(id);) {
      near.add(id);
      const task = s.helpers.taskById(id);
      id = task ? (task.parent ?? task.node) : (s.helpers.nodeById(id)?.parent ?? null);
    }
    return [...all.filter((n) => near.has(n.id)), ...all.filter((n) => !near.has(n.id))];
  }, [s.nodes, s.project?.workTypes, s.helpers, node]);

  const docs = useMemo(() => {
    const near = new Set(node ? s.helpers.contextFiles(node) : []);
    const list = s.contextResources.filter((r) => r.kind !== "feedback");
    return [...list.filter((r) => near.has(r.path)), ...list.filter((r) => !near.has(r.path))];
  }, [s.contextResources, s.helpers, node]);

  const files = useMemo(() => {
    const documented = new Set(docs.map((d) => d.path));
    const near = node ? s.helpers.contextFiles(node) : [];
    return [...near, ...s.filePaths.filter((f) => !near.includes(f))].filter(
      (f) => !documented.has(f),
    );
  }, [docs, s.filePaths, s.helpers, node]);

  const items = useMemo(() => feedbackItems(feedback.data), [feedback.data]);

  const lower = query.toLowerCase();
  const prefix = PREFIXES.find(([p]) => lower.startsWith(p));
  const only = prefix?.[1];
  const q = prefix ? lower.slice(prefix[0].length) : lower;
  const hit = (...fields: string[]) => fields.some((f) => f.toLowerCase().includes(q));
  const take = <T>(kind: CandidateKind, list: T[], map: (item: T) => Candidate): Candidate[] =>
    only && only !== kind ? [] : list.slice(0, Math.round(LIMITS[kind] * limit)).map(map);

  return [
    ...take(
      "channel",
      channels.filter((ch) => hit(ch.title, ch.id)),
      (ch) => ({ ref: `@#${ch.id}`, href: `@#${ch.id}`, label: ch.title, kind: "channel" }),
    ),
    ...take(
      "doc",
      docs.filter((d) => hit(d.title, d.path)),
      (d) => ({ ref: `@${d.path}`, href: d.path, label: d.title || d.path, kind: "doc" }),
    ),
    ...take(
      "feedback",
      items.filter((f) => hit(f.title, f.id)),
      (f) => ({
        ref: `@feedback:${f.id}`,
        href: `@feedback:${f.id}`,
        label: f.title,
        kind: "feedback",
      }),
    ),
    ...take(
      "file",
      files.filter((f) => hit(f)),
      (f) => ({ ref: `@${f}`, href: f, label: f, kind: "file" }),
    ),
    ...take(
      "memory",
      s.globalMemories.filter((m) => hit(m.title, m.id)),
      (m) => ({ ref: `@memory:${m.id}`, href: `@memory:${m.id}`, label: m.title, kind: "memory" }),
    ),
    ...take(
      "app",
      s.personalApps.filter((a) => hit(a.manifest.title, a.manifest.id)),
      (a) => ({
        ref: `@app:${a.manifest.id}`,
        href: `@app:${a.manifest.id}`,
        label: a.manifest.title,
        kind: "app",
      }),
    ),
    ...take(
      "task",
      s.tasks.filter((t) => hit(t.title, t.id)),
      (t) => ({
        ref: `@${t.id}`,
        href: `@${t.id}`,
        label: t.title,
        kind: "task",
        status: t.status,
      }),
    ),
  ];
}
