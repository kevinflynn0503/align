import type { FileDiff } from "@align/contracts";
import { IconChevronRight, IconFile } from "@tabler/icons-react";
import { useMemo, useState } from "react";

import { cn } from "../../lib/cn.js";

import { type Change, Fold, fold, Num, type Pair, parsePatch, tint, toPairs } from "./hunk.js";

/** How the reader wants every patch drawn; picked once and kept (see `view.tsx`). */
export interface DiffPrefs {
  split: boolean;
  wrap: boolean;
  fold: boolean;
}

/** One file of the change: its header row, and the patch when it is open. */
export function FilePatch({
  file,
  open,
  onToggle,
  prefs,
  split,
}: {
  file: FileDiff;
  open: boolean;
  onToggle: () => void;
  prefs: DiffPrefs;
  /** `prefs.split` once the pane is wide enough to honour it. */
  split: boolean;
}) {
  const [expanded, setExpanded] = useState<number[]>([]);
  const lines = useMemo(() => (open ? parsePatch(file.patch) : []), [file.patch, open]);
  const unified = useMemo(
    () =>
      fold<Change>(
        lines.map((l) =>
          l.kind === "hunk" ? { hunk: l.text } : { item: l, quiet: l.kind === "ctx" },
        ),
        prefs.fold,
        expanded,
      ),
    [lines, prefs.fold, expanded],
  );
  const paired = useMemo(
    () => fold<Pair>(toPairs(lines), prefs.fold, expanded),
    [lines, prefs.fold, expanded],
  );
  const expand = (id: number) => setExpanded((v) => [...v, id]);
  const text = prefs.wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre";

  return (
    <section className="overflow-hidden rounded-xl border border-line-1">
      <button
        type="button"
        onClick={onToggle}
        className="flex h-10 w-full items-center gap-2 bg-block px-3 text-left text-[12.5px] transition-colors hover:bg-active"
      >
        <IconChevronRight
          size={14}
          className={cn(
            "shrink-0 text-text-4 transition-transform duration-150",
            open && "rotate-90",
          )}
        />
        <IconFile size={14} className="shrink-0 text-text-3" />
        <span className="min-w-0 truncate font-mono text-[11.5px]">{file.path}</span>
        <span className="ml-auto shrink-0 font-mono text-[11px]">
          <span className="text-green">+{file.additions}</span>{" "}
          <span className="text-red">−{file.deletions}</span>
        </span>
      </button>
      {open && (
        <div className={cn("bg-panel", prefs.wrap ? "overflow-x-hidden" : "overflow-x-auto")}>
          <table
            className={cn(
              "w-full border-collapse font-mono text-[11.5px] leading-[1.65]",
              split && "table-fixed",
            )}
          >
            {split && (
              <colgroup>
                <col className="w-10" />
                <col />
                <col className="w-10" />
                <col />
              </colgroup>
            )}
            <tbody>
              {split
                ? paired.map((r, i) => {
                    if (r.kind === "hunk")
                      return (
                        <tr key={i}>
                          <td colSpan={4} className="bg-block px-3 py-0.5 text-[11px] text-text-3">
                            {r.text}
                          </td>
                        </tr>
                      );
                    if (r.kind === "fold")
                      return <Fold key={i} n={r.n} span={4} onClick={() => expand(r.id)} />;
                    const [before, after] = r.item;
                    return (
                      <tr key={i}>
                        <Num n={before?.old ?? null} />
                        <td className={cn("overflow-hidden px-3 align-top", tint(before?.kind))}>
                          <span className={cn("block", text)}>{before?.text ?? ""}</span>
                        </td>
                        <Num n={after?.now ?? null} />
                        <td className={cn("overflow-hidden px-3 align-top", tint(after?.kind))}>
                          <span className={cn("block", text)}>{after?.text ?? ""}</span>
                        </td>
                      </tr>
                    );
                  })
                : unified.map((r, i) => {
                    if (r.kind === "hunk")
                      return (
                        <tr key={i}>
                          <td colSpan={3} className="bg-block px-3 py-0.5 text-[11px] text-text-3">
                            {r.text}
                          </td>
                        </tr>
                      );
                    if (r.kind === "fold")
                      return <Fold key={i} n={r.n} span={3} onClick={() => expand(r.id)} />;
                    const l = r.item;
                    return (
                      <tr key={i} className={tint(l.kind)}>
                        <Num n={l.old} />
                        <Num n={l.now} />
                        <td className="px-3 align-top">
                          <span className="flex">
                            <span
                              className={cn(
                                "w-2.5 shrink-0 select-none",
                                l.kind === "add"
                                  ? "text-green"
                                  : l.kind === "del"
                                    ? "text-red"
                                    : "text-text-4",
                              )}
                            >
                              {l.kind === "add" ? "+" : l.kind === "del" ? "-" : " "}
                            </span>
                            <span className={cn("min-w-0", text)}>{l.text}</span>
                          </span>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
