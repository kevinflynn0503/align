import type {
  ConversationInput,
  ConversationSource,
  ConversationView,
  Host,
  TimelineEvent,
  TurnAttachment,
} from "@align/contracts";
import { contentKey } from "@align/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useHost } from "../host/context.js";
import { useRunStream } from "../host/queries.js";
import { toEvents } from "../host/vm-events.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "./context.js";
import { ConversationSession } from "./conversation-session.js";
import { saveNoteInputs } from "./notes.js";

export type {
  ConversationSource,
  ConversationInput,
  ConversationTurnInput,
} from "@align/contracts";
const empty: readonly ConversationView[] = [];
const sessions = new WeakMap<Host, Map<string, ConversationSession>>();
const key = (root: string) => ["files", "conversations", root];
const visible = (views: readonly ConversationView[]) =>
  views.filter(
    (view) =>
      !view.conversation.id.startsWith("triage-") && !view.conversation.id.startsWith("selection-"),
  );
export function conversationError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (text.includes("Development bridge capability is required"))
    return msg("本地开发桥授权令牌已失效，请使用终端最新链接刷新页面。");
  return /CONFLICT/.test(text) ? msg("问题已被其他地方修改，本地草稿仍保留。") : text;
}
export function useConversations() {
  const host = useHost();
  const s = useStore();
  const client = useQueryClient();
  const root = s.project?.repoRoot ?? "";
  const query = useQuery({
    queryKey: key(root),
    queryFn: async () => visible(await host.listConversations!(root)),
    enabled: Boolean(root && host.listConversations),
  });
  const create = async (
    sources: readonly ConversationSource[] = [],
    draft = "",
    agentId?: string,
  ) => {
    if (!host.saveConversation || !host.listConversations)
      throw new Error(msg("这个 Host 暂不支持问题会话"));
    const project = await host.project();
    if (project?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
    const agents = await host.agents();
    const available = agents.filter((agent) => !agent.archived);
    const target =
      agentId ??
      available.find((agent) => agent.id === project.coordinatorId)?.id ??
      available[0]?.id ??
      null;
    if (agentId && !available.some((agent) => agent.id === agentId))
      throw new Error(msg("找不到这个 Agent"));
    const input: ConversationInput = {
      id: crypto.randomUUID(),
      title: agentId
        ? msg("与 {0} 对话", available.find((agent) => agent.id === target)!.name)
        : msg("新问题"),
      draft,
      agentId: target,
      workId: null,
      sources,
    };
    let receipt: ConversationView;
    try {
      receipt = await host.saveConversation(input, null, root);
    } catch (error) {
      const recovered = (await host.listConversations(root)).find(
        (view) => view.conversation.id === input.id,
      );
      if (
        !recovered ||
        recovered.conversation.agentId !== target ||
        recovered.conversation.draft !== draft
      )
        throw error;
      receipt = recovered;
    }
    const views = visible(await host.listConversations(root));
    if (!views.some((v) => v.conversation.id === input.id && v.revision === receipt.revision))
      throw new Error(msg("问题保存后未能确认，请重试。"));
    if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
    client.setQueryData(key(root), views);
    return receipt;
  };
  const connect = async (
    id: string,
    source: ConversationSource | readonly ConversationSource[],
  ) => {
    const view = (await host.listConversations!(root)).find((v) => v.conversation.id === id);
    if (!view) throw new Error(msg("问题已不可用，本地草稿仍保留。"));
    const combined = [
      ...view.conversation.sources,
      ...(Array.isArray(source) ? source : [source as ConversationSource]),
    ];
    const sources = [...new Map(combined.map((s) => [contentKey(s.ref), s])).values()];
    if (sources.length === view.conversation.sources.length) return;
    const saved = await host.saveConversation!(
      { ...view.conversation, sources },
      view.revision,
      root,
    );
    const all = visible(await host.listConversations!(root));
    if (!all.some((v) => v.revision === saved.revision && v.conversation.id === id))
      throw new Error(msg("问题保存后未能确认，请重试。"));
    client.setQueryData(key(root), all);
  };
  const assignWork = async (id: string, workId: string | null) => {
    const all = await host.listConversations!(root);
    const view = all.find((value) => value.conversation.id === id);
    if (!view) throw new Error(msg("问题已不可用，本地草稿仍保留。"));
    if (view.conversation.workId === workId) return view;
    const receipt = await host.saveConversation!(
      { ...view.conversation, workId },
      view.revision,
      root,
    );
    const readback = visible(await host.listConversations!(root));
    if (
      readback.filter((value) => value.conversation.id === id).length !== 1 ||
      !readback.some(
        (value) =>
          value.conversation.id === id &&
          value.conversation.workId === workId &&
          value.revision === receipt.revision,
      )
    )
      throw new Error(msg("问题保存后未能确认，请重试。"));
    client.setQueryData(key(root), readback);
    return receipt;
  };
  const openForChannel = async (channelId: string, channelTitle: string, agentId?: string) => {
    if (!host.saveConversation || !host.listConversations)
      throw new Error(msg("这个 Host 暂不支持问题会话"));
    const project = await host.project();
    if (project?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
    const current = visible(await host.listConversations(root));
    const open = current.filter((view) => !view.conversation.archived);
    const existing =
      open.find(
        (view) =>
          view.conversation.workId === channelId &&
          (!agentId || view.conversation.agentId === agentId),
      ) ?? open.find((view) => view.conversation.workId === channelId);
    if (existing) {
      if (agentId && existing.conversation.agentId !== agentId) {
        const updated = await host.saveConversation(
          { ...existing.conversation, agentId },
          existing.revision,
          root,
        );
        const refreshed = visible(await host.listConversations(root));
        client.setQueryData(key(root), refreshed);
        return updated;
      }
      client.setQueryData(key(root), current);
      return existing;
    }
    const agents = await host.agents();
    const available = agents.filter((agent) => !agent.archived);
    const target =
      (agentId && available.some((agent) => agent.id === agentId) ? agentId : undefined) ??
      available.find((agent) => agent.id === project.coordinatorId)?.id ??
      available[0]?.id ??
      null;
    const input: ConversationInput = {
      id: crypto.randomUUID(),
      title: msg("#{0} 对话", channelTitle),
      draft: "",
      agentId: target,
      workId: channelId,
      sources: [],
    };
    let receipt: ConversationView;
    try {
      receipt = await host.saveConversation(input, null, root);
    } catch (error) {
      const recovered = (await host.listConversations(root)).find(
        (view) => view.conversation.id === input.id,
      );
      if (!recovered) throw error;
      receipt = recovered;
    }
    const views = visible(await host.listConversations(root));
    if (!views.some((v) => v.conversation.id === input.id && v.revision === receipt.revision))
      throw new Error(msg("问题保存后未能确认，请重试。"));
    if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
    client.setQueryData(key(root), views);
    return receipt;
  };
  /** Archived conversations leave the lists but keep their record; this brings one back or hides it. */
  const setArchived = async (id: string, archived: boolean) => {
    if (!host.archiveConversation) throw new Error(msg("这个 Host 暂不支持问题会话"));
    await host.archiveConversation(id, archived, root);
    await Promise.all([
      client.invalidateQueries({ queryKey: key(root) }),
      client.invalidateQueries({ queryKey: ["agent-activity"] }),
    ]);
  };
  const items = query.data ?? empty;
  return {
    items,
    archivedIds: new Set(
      items.filter((view) => view.conversation.archived).map((view) => view.conversation.id),
    ),
    canArchive: Boolean(host.archiveConversation),
    setArchived,
    isPending: query.isPending,
    refetch: query.refetch,
    create,
    createForAgent: async (agentId: string) => {
      if (host.listConversations && root) {
        const existing = visible(await host.listConversations(root)).find(
          (view) =>
            !view.conversation.archived &&
            view.conversation.workId === null &&
            view.conversation.agentId === agentId,
        );
        if (existing) return existing;
      }
      return create([], "", agentId);
    },
    openForChannel,
    connect,
    assignWork,
    error: query.error ? conversationError(query.error) : null,
  };
}
export function useConversationEditor(id: string) {
  const host = useHost();
  const s = useStore();
  const root = s.project?.repoRoot ?? "";
  const collection = useConversations();
  const client = useQueryClient();
  const session = useMemo(() => {
    let map = sessions.get(host);
    if (!map) {
      map = new Map();
      sessions.set(host, map);
    }
    const scope = `${root}\0${id}`;
    let found = map.get(scope);
    if (!found) {
      found = new ConversationSession({
        read: async () => {
          const view = (await host.listConversations!(root)).find((v) => v.conversation.id === id);
          if (!view) throw new Error(msg("问题已不可用，本地草稿仍保留。"));
          return view;
        },
        save: async (input, revision) => {
          if (!host.saveConversation) throw new Error(msg("这个 Host 暂不支持问题会话"));
          return host.saveConversation(input, revision, root);
        },
      });
      map.set(scope, found);
    }
    return found;
  }, [host, root, id]);
  const view = collection.items.find((v) => v.conversation.id === id);
  useEffect(() => {
    if (view) session.observe(view);
  }, [session, view]);
  useEffect(() => () => session.leave(), [session]);
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const attempt = useRef<{
    session: ConversationSession;
    input: import("@align/contracts").ConversationSendInput;
  } | null>(null);
  useEffect(() => {
    if (!state.dirty && !state.saving) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state.dirty, state.saving]);
  const send = async (attachments: readonly TurnAttachment[] = []) => {
    const text = session.getSnapshot().input?.draft.trim();
    if (!text) return;
    if (!host.sendConversation) throw new Error(msg("这个 Host 暂不支持问题会话"));
    const saved = await session.flush();
    await saveNoteInputs(
      host,
      root,
      saved.conversation.sources.flatMap((s) =>
        s.ref.kind === "note" && !s.revision ? [s.ref.id] : [],
      ),
    );
    if (
      attempt.current?.session !== session ||
      attempt.current.input.expectedRevision !== saved.revision ||
      attempt.current.input.text !== text ||
      attempt.current.input.options?.attachments?.length !== attachments.length
    )
      attempt.current = {
        session,
        input: {
          id,
          requestId: crypto.randomUUID(),
          expectedRevision: saved.revision,
          text,
          ...(attachments.length ? { options: { attachments } } : {}),
        },
      };
    const run = await host.sendConversation(attempt.current.input, root);
    if (!(await host.runs()).some((r) => r.id === run.id && r.conversationId === id))
      throw new Error(msg("会话运行尚未确认，请保留草稿后重试。"));
    attempt.current = null;
    if (session.getSnapshot().input?.draft.trim() === text) {
      session.change({ draft: "" });
      await session.flush();
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: key(root) }),
      client.invalidateQueries({ queryKey: ["runs"] }),
      client.invalidateQueries({ queryKey: ["timeline", "conversation", root, id] }),
      client.invalidateQueries({ queryKey: ["agent-activity"] }),
    ]);
    return run;
  };
  return {
    ...state,
    session,
    send,
    error: state.error ? conversationError(state.error) : collection.error,
  };
}
export function useConversationEvents(id: string) {
  const host = useHost();
  const s = useStore();
  const root = s.project?.repoRoot ?? "";
  const runs = useConversationRuns(id);
  const live = runs.find((r) => r.outcome === "running" || r.outcome === "waiting_human");
  const stream = useRunStream(live?.id, live?.outcome);
  const query = useQuery({
    queryKey: ["timeline", "conversation", root, id],
    queryFn: () => host.conversationTimeline!(id, root),
    enabled: Boolean(root && id && host.conversationTimeline),
  });
  const grouped = new Map<string, TimelineEvent[]>();
  for (const event of query.data ?? []) {
    if (event.runId === live?.id) continue;
    grouped.set(event.runId, [...(grouped.get(event.runId) ?? []), event]);
  }
  if (live) grouped.set(live.id, [...stream]);
  const events = runs.flatMap((run, i) =>
    toEvents(grouped.get(run.id) ?? [], {
      runId: run.id,
      agentId: run.agentId,
      agentName: s.helpers.agentById(run.agentId)?.name ?? "Agent",
      n: i + 1,
      live: run.id === live?.id,
      model: run.model,
      effort: run.effort,
      outcome: run.outcome,
    }).map((event) =>
      event.kind === "divider" && event.mark === "review"
        ? { ...event, text: msg("本轮对话已结束") }
        : event,
    ),
  );
  return {
    events,
    runs,
    live,
    stop: () => (live ? host.stopRun(live.id) : Promise.resolve()),
    readInput: (runId: string) => host.conversationTurnInput!(runId, root),
    error: query.error ? conversationError(query.error) : null,
  };
}
export function useConversationRuns(id: string) {
  const host = useHost();
  const root = useStore().project?.repoRoot ?? "";
  return (
    useQuery({
      queryKey: ["runs", "question", root, id],
      enabled: Boolean(root && id),
      queryFn: async () => {
        if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
        const runs = await host.runs();
        if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
        return runs
          .filter((r) => r.conversationId === id)
          .toSorted((a, b) => a.startedAt.localeCompare(b.startedAt));
      },
    }).data ?? []
  );
}
export function useConversationSources(sources: readonly ConversationSource[]) {
  const host = useHost();
  const root = useStore().project?.repoRoot ?? "";
  return (
    useQuery({
      queryKey: ["files", "question-sources", root, sources],
      enabled: Boolean(root && host.readContentVersion),
      queryFn: async () =>
        Promise.all(
          sources.map(async (source) => {
            try {
              const version = source.revision
                ? await host.readContentVersion!(source.ref, root, source.revision)
                : await host.readContentVersion!(source.ref, root);
              return {
                source,
                version,
                title:
                  source.ref.kind === "asset"
                    ? msg("图片材料")
                    : version.title || msg("未命名材料"),
                unavailable: false,
              };
            } catch {
              return { source, version: null, title: msg("材料已不可用"), unavailable: true };
            }
          }),
        ),
    }).data ?? []
  );
}
