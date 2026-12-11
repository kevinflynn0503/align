import type { FileDiff } from "@align/contracts";
import { useEffect, useRef, useState } from "react";

import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";

import { type DiffPrefs, FilePatch } from "./file.js";

/*
 * The candidate change, as a person reads it. Three switches change how it
 * reads, and only how it reads: unified or side-by-side, soft wrap, and folding
 * the runs nobody touched. They live in localStorage because a reviewer picks
 * one way and keeps it.
 */

const DIFF_KEY = "align.diff";
/** Under this much room two columns stop being readable, so side-by-side gives up. */
const SPLIT_MIN_WIDTH = 720;

function loadPrefs(): DiffPrefs {
  try {
    const raw = localStorage.getItem(DIFF_KEY);
    if (raw) {
      const v = JSON.parse(raw) as Partial<DiffPrefs>;
      return { split: v.split === true, wrap: v.wrap === true, fold: v.fold === true };
    }
  } catch {
    /* fresh start */
  }
  return { split: false, wrap: false, fold: false };
}

function Toggle({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-[12px] transition-colors",
        active
          ? "bg-purple-bg font-medium text-purple"
          : "text-text-2 hover:bg-hover hover:text-text-1",
      )}
    >
      {children}
    </button>
  );
}

/** Inside a conversation there is no room for switches: unified, unwrapped, untouched runs folded. */
const COMPACT: DiffPrefs = { split: false, wrap: false, fold: true };

export function DiffView({
  files,
  compact = false,
}: {
  files: readonly FileDiff[];
  /** Embedded variant (the session's diff card): no toolbar, unified only, does not touch the stored preference. */
  compact?: boolean;
}) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [stored, setPrefs] = useState<DiffPrefs>(loadPrefs);
  const [roomy, setRoomy] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const prefs = compact ? COMPACT : stored;

  useEffect(() => {
    if (!compact) localStorage.setItem(DIFF_KEY, JSON.stringify(stored));
  }, [stored, compact]);

  // happy-dom has no ResizeObserver; without one we simply trust side-by-side
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w > 0) setRoomy(w >= SPLIT_MIN_WIDTH);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const set = (p: Partial<DiffPrefs>) => setPrefs((v) => ({ ...v, ...p }));
  const split = prefs.split && roomy;
  const additions = files.reduce((n, f) => n + f.additions, 0);
  const deletions = files.reduce((n, f) => n + f.deletions, 0);

  return (
    <div ref={box} className="flex min-w-0 flex-col gap-3">
      {!compact && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <p className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[12px] text-text-3">
            {msg("{0} 个文件", files.length)} ·{" "}
            <span className="font-mono text-green">+{additions}</span>
            <span className="font-mono text-red">−{deletions}</span>
          </p>
          <span className="flex-1" />
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-block p-0.5">
            <Toggle active={!prefs.split} onClick={() => set({ split: false })}>
              {msg("统一")}
            </Toggle>
            <Toggle active={prefs.split} onClick={() => set({ split: true })}>
              {msg("并排")}
            </Toggle>
          </span>
          <Toggle active={prefs.wrap} onClick={() => set({ wrap: !prefs.wrap })}>
            {msg("软换行")}
          </Toggle>
          <Toggle active={prefs.fold} onClick={() => set({ fold: !prefs.fold })}>
            {msg("折叠未改动")}
          </Toggle>
          {prefs.split && !roomy && (
            <span className="text-[11px] text-text-4">{msg("窗口太窄，暂用统一")}</span>
          )}
        </div>
      )}
      <div className="flex flex-col gap-2">
        {files.map((f) => (
          <FilePatch
            key={f.path}
            file={f}
            open={!collapsed.includes(f.path)}
            onToggle={() =>
              setCollapsed((c) =>
                c.includes(f.path) ? c.filter((p) => p !== f.path) : [...c, f.path],
              )
            }
            prefs={prefs}
            split={split}
          />
        ))}
        {files.length === 0 && (
          <p className="text-[12.5px] text-text-3">{msg("这次执行没有产生文件改动。")}</p>
        )}
      </div>
    </div>
  );
}
