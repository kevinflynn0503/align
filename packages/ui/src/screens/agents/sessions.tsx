// Derived from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7
// packages/views/agents/components/tabs/activity-tab.tsx (bounded history and explicit fetch/retry).

import { useState } from "react";

import { Button, SectionLabel } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useAgentHistory, useConversations } from "../../store.js";
import { AgentReadState } from "./data-state.js";
import { AgentGroupRow } from "./group-row.js";

/** The first page is bounded; another page is requested only when the person asks. */
export function AgentHistoryList({
  id,
  onOpen,
  controls = false,
  label = msg("运行"),
}: {
  id: string;
  onOpen?: () => void;
  controls?: boolean;
  label?: string;
}) {
  const query = useAgentHistory(id);
  const conversations = useConversations();
  const [showArchived, setShowArchived] = useState(false);
  const isArchived = (group: NonNullable<typeof query.groups>[number]) =>
    group.kind === "conversation" &&
    Boolean(group.conversationId && conversations.archivedIds.has(group.conversationId));
  const visibleGroups = query.groups?.filter(
    (group) => group.kind !== "supervision" && !isArchived(group),
  );
  const archivedGroups = query.groups?.filter(isArchived) ?? [];
  const supervisionGroups = query.groups?.filter((group) => group.kind === "supervision") ?? [];
  const retry = () =>
    query.isFetchNextPageError ? query.fetchNextPage({ cancelRefetch: false }) : query.refetch();
  return (
    <>
      <AgentReadState
        pending={query.isPending}
        error={query.error}
        {...(query.isFetchNextPageError ? {} : { retry })}
      />
      <section aria-label={label}>
        {visibleGroups?.map((group) => (
          <AgentGroupRow
            key={group.id}
            group={group}
            compact={!controls}
            controls={controls}
            {...(onOpen ? { close: onOpen } : {})}
          />
        ))}
        {visibleGroups?.length === 0 && (
          <p className="px-1 text-[12px] text-text-3">{msg("还没有会话")}</p>
        )}
      </section>
      {archivedGroups.length > 0 && (
        <section aria-label={msg("已归档")}>
          <Button
            variant="ghost"
            size="xs"
            aria-expanded={showArchived}
            onClick={() => setShowArchived((open) => !open)}
          >
            {msg("已归档 ({0})", archivedGroups.length)}
          </Button>
          {showArchived &&
            archivedGroups.map((group) => (
              <AgentGroupRow key={group.id} group={group} compact={!controls} controls={controls} />
            ))}
        </section>
      )}
      {supervisionGroups.length > 0 && (
        <section aria-label={msg("监督")}>
          <SectionLabel>{msg("监督")}</SectionLabel>
          {supervisionGroups.map((group) => (
            <AgentGroupRow key={group.id} group={group} controls={controls} />
          ))}
        </section>
      )}
      {query.hasNextPage && (
        <Button
          variant="ghost"
          size="xs"
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
        >
          {query.isFetchNextPageError ? msg("重试") : msg("显示更多")}
        </Button>
      )}
    </>
  );
}
