import { msg } from "../../lib/i18n.js";

/*
 * Reading a unified diff. Parsing is deliberately minimal — the Host hands us
 * unified diffs and we only need to colour lines and keep the two line-number
 * columns honest — and folding turns the runs nobody touched into one marker.
 */

export type Line =
  | { kind: "hunk"; text: string }
  | { kind: "add" | "del" | "ctx"; text: string; old: number | null; now: number | null };

export type Change = Extract<Line, { kind: "add" | "del" | "ctx" }>;

export function parsePatch(patch: string): Line[] {
  const out: Line[] = [];
  let old = 0;
  let now = 0;
  for (const raw of patch.split("\n")) {
    if (
      raw.startsWith("--- ") ||
      raw.startsWith("+++ ") ||
      raw.startsWith("diff ") ||
      raw.startsWith("index ")
    )
      continue;
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw);
    if (hunk) {
      old = Number(hunk[1]);
      now = Number(hunk[2]);
      out.push({ kind: "hunk", text: raw });
      continue;
    }
    if (raw.startsWith("+")) out.push({ kind: "add", text: raw.slice(1), old: null, now: now++ });
    else if (raw.startsWith("-"))
      out.push({ kind: "del", text: raw.slice(1), old: old++, now: null });
    else
      out.push({
        kind: "ctx",
        text: raw.startsWith(" ") ? raw.slice(1) : raw,
        old: old++,
        now: now++,
      });
  }
  return out;
}

/** A context run has to be longer than this before it is worth hiding. */
const FOLD_AFTER = 6;

export type Entry<T> = { hunk: string } | { item: T; quiet: boolean };
export type Row<T> =
  | { kind: "hunk"; text: string }
  | { kind: "row"; item: T }
  | { kind: "fold"; id: number; n: number };

/**
 * Replaces every run of untouched rows longer than `FOLD_AFTER` with one
 * marker carrying the id the reader expands. Ids count every long run, folded
 * or not, so unified and side-by-side agree on which run is which.
 */
export function fold<T>(items: Entry<T>[], on: boolean, expanded: readonly number[]): Row<T>[] {
  const rows: Row<T>[] = [];
  let runs = 0;
  let run: T[] = [];
  const flush = () => {
    if (!run.length) return;
    if (on && run.length > FOLD_AFTER) {
      const id = runs++;
      if (expanded.includes(id)) run.forEach((item) => rows.push({ kind: "row", item }));
      else rows.push({ kind: "fold", id, n: run.length });
    } else {
      run.forEach((item) => rows.push({ kind: "row", item }));
    }
    run = [];
  };
  for (const entry of items) {
    if ("hunk" in entry) {
      flush();
      rows.push({ kind: "hunk", text: entry.hunk });
      continue;
    }
    if (entry.quiet) {
      run.push(entry.item);
      continue;
    }
    flush();
    rows.push({ kind: "row", item: entry.item });
  }
  flush();
  return rows;
}

export type Pair = [Change | null, Change | null];

/** Pairs each deleted run with the added run that replaced it, so the columns line up. */
export function toPairs(lines: Line[]): Entry<Pair>[] {
  const out: Entry<Pair>[] = [];
  let dels: Change[] = [];
  let adds: Change[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(dels.length, adds.length); i++)
      out.push({ item: [dels[i] ?? null, adds[i] ?? null], quiet: false });
    dels = [];
    adds = [];
  };
  for (const l of lines) {
    if (l.kind === "hunk") {
      flush();
      out.push({ hunk: l.text });
    } else if (l.kind === "del") dels.push(l);
    else if (l.kind === "add") adds.push(l);
    else {
      flush();
      out.push({ item: [l, l], quiet: true });
    }
  }
  flush();
  return out;
}

export function Num({ n }: { n: number | null }) {
  return (
    <td className="w-10 select-none border-r border-line-1 px-2 text-right align-top text-[10.5px] text-text-4">
      {n ?? ""}
    </td>
  );
}

export function tint(kind: Change["kind"] | undefined) {
  return kind === "add" ? "bg-tint-green" : kind === "del" ? "bg-tint-red" : undefined;
}

export function Fold({ n, span, onClick }: { n: number; span: number; onClick: () => void }) {
  return (
    <tr>
      <td colSpan={span} className="border-y border-line-1 bg-block p-0">
        <button
          type="button"
          onClick={onClick}
          className="h-6 w-full px-3 text-left font-sans text-[11px] text-text-3 hover:text-purple"
        >
          {msg("展开 {0} 行", n)}
        </button>
      </td>
    </tr>
  );
}
