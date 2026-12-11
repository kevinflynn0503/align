import { IconCheck, IconClock } from "@tabler/icons-react";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import type { Work } from "./use-work.js";

/** Linked prerequisites are actionable records, not an unconnected sentence in the task body. */
export function WorkDependencies({ work }: { work: Work }) {
  const s = useStore();
  const dependencies = work.task?.dependencies ?? work.node?.dependencies ?? [];
  if (!dependencies.length) return null;
  return (
    <section aria-label={msg("前置工作")} className="mt-5 rounded-xl border border-line-1 p-3">
      <h3 className="min-w-0 truncate px-1 pb-1 text-[12px] font-medium text-text-3">
        {msg("前置工作")}
      </h3>
      {dependencies.map((dependency) => (
        <button
          key={dependency.id}
          type="button"
          onClick={() =>
            s.open(
              s.helpers.taskById(dependency.id)
                ? { kind: "task", id: dependency.id, tab: "detail" }
                : { kind: "node", id: dependency.id },
            )
          }
          className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-1 text-left hover:bg-hover"
          title={dependency.title}
        >
          {dependency.fulfilled ? (
            <IconCheck size={14} className="shrink-0 text-green" />
          ) : (
            <IconClock size={14} className="shrink-0 text-text-3" />
          )}
          <span className="min-w-0 flex-1 truncate text-[12.5px]">{dependency.title}</span>
          <span className="shrink-0 whitespace-nowrap text-[11px] text-text-3">
            {dependency.fulfilled ? msg("已完成") : msg("等待完成")}
          </span>
        </button>
      ))}
    </section>
  );
}
