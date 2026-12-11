import { IconChevronRight, IconFileDiff } from "@tabler/icons-react";
import { useState } from "react";

import { DiffView } from "../../../components/diff/view.js";
import type { Event } from "../../../data/model.js";
import { cn } from "../../../lib/cn.js";

/**
 * One file the turn changed, where it happened (32 §12.5 `diff`). The run's
 * whole change still has its own card at the foot of the conversation; this is
 * the line you read while following what the agent did.
 */
export function FileDiff({ e }: { e: Extract<Event, { kind: "diff" }> }) {
  const [open, setOpen] = useState(false);
  const patch = e.patch;
  return (
    <section className="-mt-2 ml-[34px] min-w-0">
      <button
        type="button"
        aria-expanded={open}
        disabled={!patch}
        onClick={() => setOpen((v) => !v)}
        className="flex h-6 w-full min-w-0 items-center gap-1.5 rounded px-1.5 text-[11.5px] text-text-3 hover:bg-hover hover:text-text-2 disabled:hover:bg-transparent"
      >
        <IconChevronRight
          size={13}
          className={cn(
            "shrink-0 transition-transform",
            open && "rotate-90",
            !patch && "invisible",
          )}
        />
        <IconFileDiff size={13} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-left font-mono text-text-2">{e.path}</span>
        <span className="shrink-0 whitespace-nowrap font-mono text-[11px]">
          <span className="text-green">+{e.additions}</span>{" "}
          <span className="text-red">−{e.deletions}</span>
        </span>
      </button>
      {open && patch && (
        <div className="mt-1 min-w-0 overflow-hidden rounded-lg border border-line-1 bg-panel p-2">
          <DiffView
            files={[{ path: e.path, additions: e.additions, deletions: e.deletions, patch }]}
            compact
          />
        </div>
      )}
    </section>
  );
}
