import type { RunOutcome, TimelineEvent, TurnAttachment } from "@align/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useHost } from "../host/context.js";
import { toEvents } from "../host/vm-events.js";
import { toAgents } from "../host/vm.js";
import type { Agent } from "../data/model.js";
import { msg } from "../lib/i18n.js";

/*
 * The front desk's one long conversation (architecture.md §1.2). It lives in the front desk's
 * own place on the Host, reached by passing that place's root to the conversation calls, so a
 * window talks to it without leaving the open project.
 */

const CONVERSATION_ID = "front-desk";
const ENDED: ReadonlySet<RunOutcome> = new Set([
  "done",
  "failed",
  "stopped",
  "interrupted",
] as RunOutcome[]);

export interface DeskChat {
  /** Null until a front desk is chosen, or on a Host without one. */
  readonly agent: Agent | null;
  readonly events: ReturnType<typeof toEvents>;
  readonly liveRunId: string | null;
  readonly loading: boolean;
  readonly error: string | null;
  send(text: string, attachments?: readonly TurnAttachment[]): Promise<void>;
  stop(): Promise<void>;
}

/** The runs of a timeline in order, each with its events and whether it is still going. */
function byRun(timeline: readonly (TimelineEvent & { runId: string })[]) {
  const runs = new Map<string, { events: TimelineEvent[]; outcome: RunOutcome | undefined }>();
  for (const event of timeline) {
    const run = runs.get(event.runId) ?? { events: [], outcome: undefined };
    run.events.push(event);
    if (event.kind === "status") run.outcome = event.outcome;
    runs.set(event.runId, run);
  }
  return [...runs.entries()];
}

/** The front desk's Agent alone, for an entry that shows its face and name. */
export function useDeskAgent(): Agent | null {
  const host = useHost();
  const where = useQuery({
    queryKey: ["desk", "where"],
    queryFn: async () => (await host.frontDeskConversation?.()) ?? null,
  });
  const agent = where.data?.agent;
  return agent ? (toAgents([agent], [])[0] ?? null) : null;
}

export function useDeskChat(): DeskChat {
  const host = useHost();
  const client = useQueryClient();
  const where = useQuery({
    queryKey: ["desk", "where"],
    queryFn: async () => (await host.frontDeskConversation?.()) ?? null,
  });
  const root = where.data?.root ?? "";
  const hostAgent = where.data?.agent ?? null;
  const agent = hostAgent ? (toAgents([hostAgent], [])[0] ?? null) : null;
  // The conversation is made the first time the front desk is used.
  const conversation = useQuery({
    queryKey: ["desk", "conversation", root],
    enabled: Boolean(root && agent && host.listConversations && host.saveConversation),
    queryFn: async () => {
      const found = (await host.listConversations!(root)).find(
        (view) => view.conversation.id === CONVERSATION_ID,
      );
      if (found) return found;
      return host.saveConversation!(
        {
          id: CONVERSATION_ID,
          title: msg("前台"),
          draft: "",
          agentId: agent!.id,
          workId: null,
          sources: [],
        },
        null,
        root,
      );
    },
  });
  const timeline = useQuery({
    queryKey: ["desk", "timeline", root],
    enabled: Boolean(root && conversation.data && host.conversationTimeline),
    queryFn: () => host.conversationTimeline!(CONVERSATION_ID, root),
    // a reply streams into the timeline; read it often only while one is coming
    refetchInterval: (query) => {
      const runs = byRun(query.state.data ?? []);
      const last = runs.at(-1)?.[1];
      return last && !(last.outcome && ENDED.has(last.outcome)) ? 700 : false;
    },
  });
  const runs = byRun(timeline.data ?? []);
  const lastRun = runs.at(-1);
  const liveRunId =
    lastRun && !(lastRun[1].outcome && ENDED.has(lastRun[1].outcome)) ? lastRun[0] : null;
  const events = runs.flatMap(([runId, run], i) =>
    toEvents(run.events, {
      runId,
      agentId: agent?.id ?? "",
      agentName: agent?.name ?? "Agent",
      n: i + 1,
      live: runId === liveRunId,
      outcome: run.outcome,
    }),
  );
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["desk", "conversation", root] }),
      client.invalidateQueries({ queryKey: ["desk", "timeline", root] }),
    ]);
  const error = where.error ?? conversation.error ?? timeline.error;
  return {
    agent,
    events,
    liveRunId,
    loading: where.isLoading || conversation.isLoading,
    error: error ? (error instanceof Error ? error.message : String(error)) : null,
    send: async (text, attachments = []) => {
      if (!root || !host.listConversations || !host.sendConversation) return;
      const view = (await host.listConversations(root)).find(
        (item) => item.conversation.id === CONVERSATION_ID,
      );
      if (!view) throw new Error(msg("问题已不可用，本地草稿仍保留。"));
      await host.sendConversation(
        {
          id: CONVERSATION_ID,
          requestId: crypto.randomUUID(),
          expectedRevision: view.revision,
          text,
          ...(attachments.length ? { options: { attachments: [...attachments] } } : {}),
        },
        root,
      );
      await refresh();
    },
    stop: async () => {
      if (liveRunId) await host.stopRun(liveRunId);
      await refresh();
    },
  };
}
