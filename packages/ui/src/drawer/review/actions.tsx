import type { Review } from "@align/contracts";
import { TextInput } from "@mantine/core";
import { IconCheck, IconPlayerPlay } from "@tabler/icons-react";
import { useState } from "react";

import { Button } from "../../components/primitives.js";
import type { Task } from "../../data/model.js";
import { useBusy } from "../../lib/busy.js";
import { msg } from "../../lib/i18n.js";
import { rejectDeliveryText } from "../../lib/reject-delivery.js";
import { useStore } from "../../store.js";

/** Rejecting asks for a reason: it is the only thing the Agent gets to work from. */
export function ReviewActions({
  t,
  disabled = false,
  suggestedReason = "",
}: {
  t: Task;
  disabled?: boolean;
  /** What a reviewer said must change; rejecting starts from it. */
  suggestedReason?: string;
}) {
  const s = useStore();
  const [reason, setReason] = useState<string | null>(null);
  // merging runs git; the task's status is what says it happened
  const { busy, start, finish } = useBusy(t.status);
  if (reason !== null) {
    return (
      <>
        <TextInput
          size="xs"
          autoFocus
          className="min-w-0 flex-1"
          placeholder={msg("哪里需要改？这句话会交给 Agent")}
          value={reason}
          onChange={(e) => setReason(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && reason.trim()) {
              start();
              void s.reject(t.id, reason.trim()).finally(finish);
            }
            if (e.key === "Escape") setReason(null);
          }}
        />
        <Button variant="ghost" size="sm" onClick={() => setReason(null)}>
          {msg("取消")}
        </Button>
        <Button
          variant="primary"
          size="sm"
          loading={busy}
          disabled={!reason.trim()}
          onClick={() => {
            start();
            void s.reject(t.id, reason.trim()).finally(finish);
          }}
        >
          {msg("打回")}
        </Button>
      </>
    );
  }
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy || disabled}
        onClick={() => setReason(suggestedReason)}
      >
        {msg("打回")}
      </Button>
      <Button
        variant="primary"
        size="sm"
        loading={busy}
        disabled={disabled}
        onClick={() => {
          start();
          void s.merge(t.id).finally(finish);
        }}
      >
        <IconCheck size={14} /> {msg("合并")}
      </Button>
    </>
  );
}

/** The foot of the review pane: what merging means, or that the decision is already made. */
export function ReviewBar({
  t,
  decided,
  delivery,
  checking = false,
  suggestedReason = "",
}: {
  t: Task;
  decided: boolean;
  /** Where the rejection reason went, when this change was sent back. */
  delivery?: Review["rejectDelivery"];
  checking?: boolean;
  suggestedReason?: string;
}) {
  const s = useStore();
  if (decided) {
    return (
      <div className="flex items-center gap-2 border-t border-line-1 px-4 py-3 text-[12px] text-text-3">
        <span role="status" className="min-w-0 shrink truncate">
          {delivery
            ? `${msg("已打回")} · ${rejectDeliveryText(delivery)}`
            : msg("这次改动已经处理过了。")}
        </span>
        <span className="min-w-2 flex-1" />
        <Button variant="secondary" size="sm" onClick={() => s.dispatch(t.id)}>
          <IconPlayerPlay size={13} /> {msg("重新执行")}
        </Button>
      </div>
    );
  }
  return (
    // the sentence explaining 合并 is what shortens at 360px, not the buttons
    <div className="flex items-center gap-2 border-t border-line-1 px-4 py-3">
      <span className="min-w-0 shrink truncate text-[12px] text-text-3">
        {msg("合并会把工作区的提交带到主分支。")}
      </span>
      <span className="min-w-2 flex-1" />
      <ReviewActions t={t} disabled={checking} suggestedReason={suggestedReason} />
    </div>
  );
}
