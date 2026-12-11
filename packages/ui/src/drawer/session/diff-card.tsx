import type { FileDiff } from "@align/contracts";
import { IconChevronRight, IconFileDiff } from "@tabler/icons-react";
import { useState } from "react";

import { DiffView } from "../../components/diff/view.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";

/**
 * The run's change, folded into its conversation (32 §12.5 `diff`): one line
 * with the totals, the unified patch behind it. The 改动 pane stays the place
 * to decide; this is where you glance while reading what the agent said.
 */
export function DiffCard({ files }: { files: readonly FileDiff[] }) {
  const [open, setOpen] = useState(false);
  const additions = files.reduce((n, f) => n + f.additions, 0);
  const deletions = files.reduce((n, f) => n + f.deletions, 0);
  return (
    <section className="ml-[34px] min-w-0 overflow-hidden rounded-xl border border-line-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 w-full min-w-0 items-center gap-2 bg-block px-3 text-left text-[12px] text-text-2 hover:bg-active"
      >
        <IconChevronRight
          size={13}
          className={cn("shrink-0 text-text-4 transition-transform", open && "rotate-90")}
        />
        <IconFileDiff size={13} className="shrink-0 text-text-3" />
        <span className="min-w-0 truncate">{msg("改动 {0} 个文件", files.length)}</span>
        <span className="shrink-0 whitespace-nowrap font-mono text-[11px]">
          <span className="text-green">+{additions}</span>{" "}
          <span className="text-red">−{deletions}</span>
        </span>
      </button>
      {open && (
        <div className="bg-panel p-2">
          <DiffView files={files} compact />
        </div>
      )}
    </section>
  );
}
