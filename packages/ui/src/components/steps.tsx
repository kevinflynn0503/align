import { cn } from "../lib/cn.js";

/*
 * The two ways a numbered sequence appears before the board: a quiet row of
 * labels that explains the loop (欢迎, and the last step of the guided flow),
 * and the rail that says where in the flow you are.
 */

/**
 * `1 描述一个目标  2 总负责拆成任务  3 …` — 12px labels, nothing clickable.
 * `stacked` puts them one per line, for a narrow column.
 */
export function NumberedSteps({
  items,
  stacked,
}: {
  items: string[];
  stacked?: boolean | undefined;
}) {
  return (
    <ol
      className={cn(
        "flex",
        stacked ? "flex-col gap-2.5" : "flex-wrap items-center gap-x-9 gap-y-2.5",
      )}
    >
      {items.map((label, i) => (
        <li key={label} className="flex min-w-0 items-center gap-2">
          <span className="grid size-[18px] shrink-0 place-items-center rounded-full bg-block font-mono text-[10px] text-text-3">
            {i + 1}
          </span>
          <span className="min-w-0 truncate text-[12px] text-text-2">{label}</span>
        </li>
      ))}
    </ol>
  );
}

/** Where the guided flow stands: the step you are on is purple, the rest quiet. */
export function StepRail({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex items-center gap-2.5">
      {steps.map((label, i) => {
        const n = i + 1;
        const here = n === current;
        return (
          <li key={label} className="flex min-w-0 items-center gap-2.5">
            {i > 0 && <span aria-hidden className="h-px w-6 shrink-0 bg-line-2" />}
            <span
              aria-current={here || undefined}
              className={cn(
                "flex min-w-0 items-center gap-1.5 whitespace-nowrap text-[12px]",
                here ? "text-purple" : n < current ? "text-text-3" : "text-text-4",
              )}
            >
              <span
                className={cn(
                  "grid size-[18px] shrink-0 place-items-center rounded-full font-mono text-[10px]",
                  here ? "bg-purple-bg text-purple" : "bg-block",
                )}
              >
                {n}
              </span>
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
