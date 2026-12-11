import { Button } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { agentReadError } from "../../store.js";

/** A failed read stays visible even when React Query retains an earlier snapshot. */
export function AgentReadState({
  pending,
  error,
  retry,
}: {
  pending: boolean;
  error: unknown;
  retry?: () => unknown;
}) {
  if (error)
    return (
      <div role="alert" className="flex min-w-0 items-center gap-2 text-[12px] text-red">
        <p className="min-w-0 flex-1 break-words">{agentReadError(error)}</p>
        {retry && (
          <Button variant="ghost" size="xs" onClick={() => void retry()}>
            {msg("重试")}
          </Button>
        )}
      </div>
    );
  return pending ? (
    <p role="status" className="text-[12px] text-text-3">
      {msg("加载中…")}
    </p>
  ) : null;
}
