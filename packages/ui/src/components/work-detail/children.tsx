import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";

import { msg } from "../../lib/i18n.js";
import { canContain, useStore } from "../../store.js";
import { AgentAvatar, Button } from "../primitives.js";
import { StateDot } from "../pickers/marks.js";
import { ProgressRing } from "../rows/progress-ring.js";

import { Section } from "./section.js";
import type { Work } from "./use-work.js";

/**
 * What hangs under this work: sub-nodes and tasks for a node, subtasks for a
 * task. One row each — state, name, owner, when — and a ring that says how
 * many are done. Adding one happens here, where its absence is noticed.
 */
export function WorkChildren({ work }: { work: Work }) {
  const s = useStore();
  const types = s.project?.workTypes;
  const canAdd =
    !types ||
    types.some((type) => type.role === "task" && canContain(types, work.type.id, type.id));
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const done = work.children.filter((child) => child.done).length;
  if (!work.children.length && !canAdd) return null;
  const add = () => {
    const title = draft.trim();
    if (title) {
      if (work.kind === "task") s.addSubtask(work.id, title);
      else void s.createTask({ title, node: work.id });
    }
    setDraft("");
    setAdding(false);
  };
  return (
    <Section
      title={
        <>
          {work.kind === "task" ? msg("子任务") : msg("子项")}
          {work.children.length > 0 && <ProgressRing done={done} total={work.children.length} />}
        </>
      }
      right={
        canAdd && (
          <Button variant="link" size="xs" onClick={() => setAdding(true)}>
            <IconPlus size={13} /> {msg("添加")}
          </Button>
        )
      }
    >
      {work.children.length > 0 && (
        <ul className="-mx-2">
          {work.children.map((child) => (
            <li key={child.id}>
              <button
                type="button"
                onClick={() =>
                  s.open(
                    child.kind === "task"
                      ? { kind: "task", id: child.id, tab: "detail" }
                      : { kind: "node", id: child.id },
                  )
                }
                className="flex h-8 w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-left text-[13px] hover:bg-hover"
              >
                <StateDot tone={child.tone} pulse={child.live} />
                <span
                  className={`min-w-0 flex-1 truncate ${child.done ? "text-text-3" : "text-text-1"}`}
                >
                  {child.title}
                </span>
                {child.stateLabel && (
                  <span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">
                    {child.stateLabel}
                  </span>
                )}
                {child.updated && (
                  <span className="w-[64px] shrink-0 truncate text-right text-[11.5px] tabular-nums text-text-3">
                    {child.updated}
                  </span>
                )}
                <AgentAvatar agent={child.owner} size={18} badge={false} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <input
          autoFocus
          aria-label={msg("新子项的标题")}
          placeholder={work.kind === "task" ? msg("子任务标题，回车创建") : msg("标题，回车创建")}
          value={draft}
          onChange={(e) => setDraft(e.currentTarget.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key === "Enter") add();
            if (e.key === "Escape") {
              setDraft("");
              setAdding(false);
            }
          }}
          className="mt-1 h-8 w-full rounded-lg bg-block px-2.5 text-[13px] text-text-1 outline-none placeholder:text-text-4"
        />
      ) : (
        work.children.length === 0 && (
          <p className="text-[12.5px] text-text-3">
            {work.kind === "task" ? msg("还没有子任务") : msg("还没有子项")}
          </p>
        )
      )}
    </Section>
  );
}
