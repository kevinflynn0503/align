import type { CheckResult } from "@align/contracts";
import { IconCheck, IconX } from "@tabler/icons-react";
import { useState } from "react";

import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";

/*
 * The project's checks, as the reviewer meets them: one line each, the failing
 * ones already open on their output, because that is the only reason to look.
 */

export function ReviewChecks({ checks }: { checks: readonly CheckResult[] }) {
  if (checks.length === 0) return null;
  const failed = checks.filter((c) => c.exitCode !== 0).length;
  return (
    <div className="flex flex-col gap-1.5">
      <p className={cn("text-[12px]", failed ? "text-red" : "text-green")}>
        {failed ? msg("{0} 项检查未通过", failed) : msg("检查全部通过")}
      </p>
      {checks.map((c) => (
        <Check key={c.command} check={c} />
      ))}
    </div>
  );
}

function Check({ check }: { check: CheckResult }) {
  const [open, setOpen] = useState(check.exitCode !== 0);
  const ok = check.exitCode === 0;
  return (
    <div className="overflow-hidden rounded-lg bg-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-9 w-full items-center gap-2 px-3 text-left text-[12.5px]"
      >
        <span
          className={cn(
            "grid size-4 shrink-0 place-items-center rounded-full",
            ok ? "bg-green/15 text-green" : "bg-red/15 text-red",
          )}
        >
          {ok ? <IconCheck size={11} stroke={2.6} /> : <IconX size={11} stroke={2.6} />}
        </span>
        <span className="min-w-0 truncate font-mono text-[11.5px]">{check.command}</span>
        <span className="ml-auto shrink-0 text-[11.5px] text-text-3">
          {ok ? msg("通过") : msg("退出码 {0}", check.exitCode)}
        </span>
      </button>
      {open && check.tail && (
        <pre className="overflow-x-auto whitespace-pre px-3 pb-2.5 font-mono text-[11px] leading-[1.6] text-text-2">
          {check.tail}
        </pre>
      )}
    </div>
  );
}
