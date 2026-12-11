import type { OnboardingDraft } from "@align/contracts";

import { msg } from "../../lib/i18n.js";
import type { useOnboardingFlow } from "../../store.js";

export type OnboardingUiFlow = ReturnType<typeof useOnboardingFlow> & { draft: OnboardingDraft };

/** Controller errors already live in its observable state; event handlers must settle on exit. */
export function runOnboardingAction(action: Promise<unknown>): void {
  void action.catch(() => undefined);
}

export function FlowError({
  flow,
}: {
  flow: Pick<ReturnType<typeof useOnboardingFlow>, "error" | "reload">;
}) {
  return flow.error ? (
    <div role="alert" className="flex min-w-0 items-center gap-3 text-[12px] text-red">
      <p className="min-w-0 flex-1 break-words">{flow.error}</p>
      <button
        type="button"
        className="shrink-0 whitespace-nowrap text-text-2"
        onClick={() => runOnboardingAction(flow.reload())}
      >
        {msg("重试读取")}
      </button>
    </div>
  ) : null;
}
