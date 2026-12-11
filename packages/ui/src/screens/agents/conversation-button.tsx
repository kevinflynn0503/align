import { IconMessage } from "@tabler/icons-react";
import { useState } from "react";
import { Button } from "../../components/primitives.js";
import type { Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { useConversations, useStore } from "../../store.js";
import { agentOperationError } from "./operations.js";

/** Create/read back one real Conversation, then navigate by that record's ID. */
export function AgentConversationButton({
  agent,
  compact = false,
  label,
}: {
  agent: Agent;
  compact?: boolean;
  label?: string;
}) {
  const s = useStore(),
    conversations = useConversations();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <Button
        variant={compact ? "ghost" : "secondary"}
        size={compact ? "xs" : "sm"}
        leftSection={<IconMessage size={14} />}
        disabled={agent.archived}
        loading={busy}
        onClick={() => {
          setBusy(true);
          setError(null);
          void conversations
            .createForAgent(agent.id)
            .then((view) => s.go(`conversation:${view.conversation.id}`))
            .catch((cause) => setError(agentOperationError(cause)))
            .finally(() => setBusy(false));
        }}
      >
        {label ?? msg("新建对话")}
      </Button>
      {error && (
        <p role="alert" className="min-w-0 basis-full break-words text-[12px] text-red">
          {error}
        </p>
      )}
    </div>
  );
}
