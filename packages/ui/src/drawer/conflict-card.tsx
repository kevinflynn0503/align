import { IconGitMerge } from "@tabler/icons-react";

import { Row } from "../components/primitives.js";
import type { Attention } from "../data/model.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "../store.js";

/*
 * A merge that did not go through (32 §9; 33 §7 A9). Nothing about it is
 * decided in the item — the files are — so its one action is a jump to the
 * task's change, which is where a person can merge again or send it back.
 */

export function ConflictJump({ a, className }: { a: Attention; className?: string }) {
  const s = useStore();
  const taskId = a.task;
  if (!taskId) return null;
  return (
    <Row
      icon={<IconGitMerge />}
      className={cn("bg-block text-[12.5px] hover:bg-active", className)}
      onClick={() => s.open({ kind: "task", id: taskId, tab: "detail", pane: "diff" })}
    >
      {msg("查看改动")}
    </Row>
  );
}

/** The same jump as a card, for the task drawer where there is no item list around it. */
export function ConflictCard({ taskId }: { taskId: string }) {
  const s = useStore();
  const item = s.attention.find((x) => x.kind === "conflict" && x.task === taskId);
  if (!item) return null;
  return (
    <div className="mb-4 flex flex-col gap-2.5 rounded-xl border border-purple-border bg-purple-bg p-3">
      <p className="text-[13px] font-semibold">{item.title}</p>
      <p className="text-[12.5px] text-text-2">{item.why}</p>
      {item.files && (
        <div className="rounded-lg bg-panel px-3 py-2 font-mono text-[11.5px] text-text-2">
          {item.files.join("\n")}
        </div>
      )}
      <ConflictJump a={item} className="bg-panel hover:bg-block" />
    </div>
  );
}
