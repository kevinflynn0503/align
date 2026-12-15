import type {
  Host,
  Agent,
  AgentActivityQuery,
  AgentActivityHistoryQuery,
  Annotation,
  Area,
  Collection,
  BoardClaim,
  BoardReadQuery,
  BoardReadResult,
  ChannelPin,
  ContextResource,
  GlobalMemoryItem,
  InboxItem,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  Project,
  Review,
  Run,
  UsageSummary,
  TimelineEvent,
  RuntimeInfo,
  Table,
  Task,
  Workspace,
  Understanding,
  OnboardingView,
} from "@align/contracts";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { msg } from "../lib/i18n.js";
import { queryKey, useHost } from "./context.js";

const empty = [] as const;

export const onboardingQueryKey = (root?: string | null) => ["onboarding", root ?? null] as const;

export function useOnboardingQuery(root?: string | null) {
  const host = useHost();
  return useQuery({
    queryKey: onboardingQueryKey(root),
    queryFn: () => host.readOnboarding(root!),
    enabled: Boolean(root),
    refetchOnWindowFocus: true,
    structuralSharing: (previous, incoming) => {
      const before = previous as OnboardingView | undefined;
      const after = incoming as OnboardingView;
      // A read begun before a confirmed write may arrive after its receipt.
      return before?.state &&
        before.state.repoRoot === root &&
        (!after.state || before.state.revision > after.state.revision)
        ? before
        : after;
    },
  });
}

/**
 * Project-scoped collections are cached under the repository root they were read for. The Host
 * answers for one project at a time, so an answer belongs to the key that asked: a read that
 * began in project A and ends in B can only fill A's entry, and B never shows A's data. They wait
 * for the project query, because the key is not known before it.
 */
export const scopedKey = (collection: Collection, root: string | null | undefined) =>
  [collection, root ?? null] as const;

/**
 * Which project the Host is on, read after a fetch finished at `finishedAt`. A read that began
 * after that moment answers for every fetch that finished before it, so a burst of fetches ending
 * together shares one read instead of asking once each.
 */
const rootReads = new WeakMap<Host, { startedAt: number; read: Promise<string | null> }>();
function hostRootAfter(host: Host, finishedAt: number, fallback: string | null) {
  if (typeof host.project !== "function") return Promise.resolve(fallback);
  const shared = rootReads.get(host);
  if (shared && shared.startedAt >= finishedAt) return shared.read;
  const read = host.project().then((project) => project?.repoRoot ?? null);
  rootReads.set(host, { startedAt: performance.now(), read });
  return read;
}

function useScopedQuery<T>(
  collection: Collection,
  fetch: (root: string | null) => Promise<T>,
  extra: readonly unknown[] = [],
) {
  const host = useHost();
  const client = useQueryClient();
  const project = useProjectQuery().data;
  const root = project === undefined ? undefined : (project?.repoRoot ?? null);
  const key = [...scopedKey(collection, root), ...extra];
  return useQuery({
    queryKey: key,
    queryFn: async () => {
      const value = await fetch(root ?? null);
      // Most Host reads cannot say which project they answered for. An answer that arrives after
      // the Host moved on is another project's: this entry keeps what it had.
      const now = await hostRootAfter(host, performance.now(), root ?? null);
      if (now === (root ?? null)) return value;
      const kept = client.getQueryData<T>(key);
      if (kept !== undefined) return kept;
      throw new Error(msg("项目或工作已切换"));
    },
    enabled: root !== undefined,
  });
}

export function useProjectQuery() {
  const host = useHost();
  return useQuery({ queryKey: queryKey("project"), queryFn: () => host.project() });
}
export function useProject(): Project | null | undefined {
  return useProjectQuery().data;
}
export function useAreas(): readonly Area[] {
  const host = useHost();
  return useScopedQuery("areas", () => host.areas()).data ?? empty;
}
/** A short stand-in for a list in a key: a list read again with equal content keeps its identity. */
const versions = new WeakMap<object, number>();
let lastVersion = 0;
const versionOf = (value: object) => {
  let v = versions.get(value);
  if (v === undefined) versions.set(value, (v = ++lastVersion));
  return v;
};

export function useContextResourcesQuery() {
  const host = useHost();
  const project = useProject();
  const root = project?.repoRoot;
  const areas = useAreas();
  return useQuery<readonly ContextResource[]>({
    // The registered documents follow the work tree (an area's docs); keying on the list itself
    // made every render hash the whole tree.
    queryKey: ["files", "context", root, versionOf(areas)],
    queryFn: () =>
      root && host.contextResources ? host.contextResources(root) : Promise.resolve(empty),
  });
}
export function useTasks(): readonly Task[] {
  const host = useHost();
  return useScopedQuery("tasks", () => host.tasks()).data ?? empty;
}
export function useAgents(): readonly Agent[] {
  const host = useHost();
  return useScopedQuery("agents", () => host.agents()).data ?? empty;
}
export function useRuns(): readonly Run[] {
  const host = useHost();
  return useScopedQuery("runs", () => host.runs()).data ?? empty;
}
export function useWorkspaces(): readonly Workspace[] {
  const host = useHost();
  return useScopedQuery("workspaces", () => host.workspaces()).data ?? empty;
}
export function useUnderstanding(areaId: string | null): Understanding | undefined {
  const host = useHost();
  return useScopedQuery(
    "understanding",
    () =>
      host.understanding ? host.understanding(areaId) : Promise.resolve(emptyUnderstanding(areaId)),
    [areaId ?? "project"],
  ).data;
}

const emptyEntry = { text: "", source: "agent" as const, updatedAt: null };
export function emptyUnderstanding(areaId: string | null): Understanding {
  return {
    areaId,
    goal: emptyEntry,
    boundaries: emptyEntry,
    current: emptyEntry,
    open: emptyEntry,
  };
}

export function useInbox(): readonly InboxItem[] {
  const host = useHost();
  return useScopedQuery("inbox", () => host.inbox()).data ?? empty;
}
export function useReviews(): readonly Review[] {
  const host = useHost();
  return useScopedQuery("reviews", () => host.reviews()).data ?? empty;
}
export function useTables(): readonly Table[] {
  const host = useHost();
  return useScopedQuery("tables", () => host.tables()).data ?? empty;
}
export function useAnnotations(): readonly Annotation[] {
  const host = useHost();
  return useScopedQuery("annotations", (root) => host.annotations(root ?? undefined)).data ?? empty;
}
/** The cached probe results; `Change{runtimes}` after a probe refetches them. */
export function useRuntimesQuery() {
  const host = useHost();
  return useQuery({ queryKey: queryKey("runtimes"), queryFn: () => host.runtimes() });
}
export function useRuntimes(): readonly RuntimeInfo[] {
  return useRuntimesQuery().data ?? empty;
}

/**
 * The team's usage over the last `days` days (extensions-collaboration.md
 * §13.5). Keyed under `runs`, so a Run starting or ending refetches it.
 */
export function useUsageSummaryQuery(days: number) {
  const host = useHost();
  const root = useProject()?.repoRoot;
  return useQuery({
    queryKey: [...queryKey("runs"), "usage", root, days],
    enabled: Boolean(root),
    queryFn: async () => {
      if (!root || (await host.project())?.repoRoot !== root)
        throw new Error(msg("项目或工作已切换"));
      const now = Date.now();
      const summary = await host.usageSummary({
        from: new Date(now - days * 24 * 3600 * 1000).toISOString(),
        to: new Date(now + 60_000).toISOString(),
      });
      if ((await host.project())?.repoRoot !== root) throw new Error(msg("项目或工作已切换"));
      return summary;
    },
  });
}

export function useUsageSummary(days: number): UsageSummary | undefined {
  return useUsageSummaryQuery(days).data;
}

/** True until the collections every screen needs have arrived once. */
export function useCoreLoading(): { loading: boolean; error: string | null } {
  const host = useHost();
  const p = useProjectQuery();
  const a = useScopedQuery("areas", () => host.areas());
  const t = useScopedQuery("tasks", () => host.tasks());
  const g = useScopedQuery("agents", () => host.agents());
  const c = useContextResourcesQuery();
  const failed = [p, a, t, g, c].find((q) => q.isError);
  return {
    loading: p.isPending || a.isPending || t.isPending || g.isPending || c.isPending,
    error: failed
      ? failed.error instanceof Error
        ? failed.error.message
        : String(failed.error)
      : null,
  };
}

export function useReviewOf(runId: string | undefined): Review | undefined {
  const reviews = useReviews();
  return runId ? reviews.find((r) => r.runId === runId) : undefined;
}

export function useTaskTimeline(taskId: string | undefined) {
  const host = useHost();
  const root = useProject()?.repoRoot ?? null;
  return useQuery({
    queryKey: ["timeline", root, taskId],
    queryFn: () => host.taskTimeline(taskId!),
    enabled: Boolean(taskId),
  }).data;
}

export function useFileContentQuery(path: string | null) {
  const host = useHost();
  const root = useProject()?.repoRoot;
  return useQuery({
    queryKey: ["files", "content", root, path],
    queryFn: () => host.readFile(path!, root),
    enabled: Boolean(root && path),
  });
}

export function useContextAssetQuery(path: string | null) {
  const host = useHost();
  const root = useProject()?.repoRoot;
  return useQuery({
    queryKey: ["files", "asset", root, path],
    queryFn: () => host.readContextAsset(path!, root),
    enabled: Boolean(root && path),
  });
}

export function useFileHistoryQuery(path: string | null) {
  const host = useHost();
  const root = useProject()?.repoRoot;
  return useQuery({
    queryKey: ["files", "history", root, path],
    queryFn: () => (host.fileHistory ? host.fileHistory(path!, root) : Promise.resolve([])),
    enabled: Boolean(root && path),
  });
}

/**
 * The file as a commit left it. `null` while it loads and on a Host that keeps
 * no history; the empty string means the ref does not carry the file yet.
 */
export function useFileAtQuery(path: string | null, ref: string | null) {
  const host = useHost();
  const root = useProject()?.repoRoot;
  return useQuery({
    queryKey: ["files", "at", root, path, ref],
    queryFn: () => (host.readFileAt ? host.readFileAt(path!, ref!, root) : Promise.resolve("")),
    enabled: Boolean(root && path && ref),
  });
}

const LIMIT = 2000;

/** Subscribes to one Run's stream; keeps the last 2,000 events and reconnects when a run reopens without flashing blank. */
export function useRunStream(
  runId: string | undefined,
  outcome?: string,
): readonly TimelineEvent[] {
  const host = useHost();
  const runs = useRuns();
  const effectiveOutcome =
    outcome ?? (runId ? runs.find((run) => run.id === runId)?.outcome : undefined);
  const [events, setEvents] = useState<readonly TimelineEvent[]>([]);
  const scopeRef = useRef<{ host: typeof host; runId: string | undefined }>({ host, runId });
  const seenRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const sameRun = scopeRef.current.host === host && scopeRef.current.runId === runId;
    if (!sameRun) {
      scopeRef.current = { host, runId };
      seenRef.current = new Set();
      setEvents([]);
    }
    if (!runId) return;
    let cancelled = false;
    const seen = seenRef.current;
    const iter = host.runStream(runId)[Symbol.asyncIterator]();
    (async () => {
      while (!cancelled) {
        const next = await iter.next();
        if (cancelled || next.done) return;
        const event = next.value;
        const fingerprint = JSON.stringify(event);
        if (seen.has(fingerprint)) continue;
        seen.add(fingerprint);
        setEvents((prev) => (prev.length >= LIMIT ? [...prev.slice(1), event] : [...prev, event]));
      }
    })().catch(() => undefined);
    return () => {
      cancelled = true;
      void iter.return?.().catch(() => undefined);
    };
  }, [host, runId, effectiveOutcome]);
  return events;
}

type RunStreamSubscription = {
  outcome: string;
  seen: Set<string>;
  cancel: () => void;
};

/** Streams several Runs at once (the Coordinator's chat history), managing subscriptions incrementally so cached runs never flash blank. */
export function useRunStreams(runIds: readonly string[]): {
  [runId: string]: readonly TimelineEvent[];
} {
  const host = useHost();
  const runs = useRuns();
  // A finished chat Run can be reused for a follow-up turn. Its stream ends
  // after the first terminal status, so restart only that Run's reader when
  // its outcome reopens; finished Runs stay cached without wiping the map.
  const lifecycleKey = runIds
    .map((id) => `${id}:${runs.find((run) => run.id === id)?.outcome ?? "missing"}`)
    .join("|");
  const [byRun, setByRun] = useState<{ [runId: string]: readonly TimelineEvent[] }>({});
  const hostRef = useRef(host);
  const subsRef = useRef<Map<string, RunStreamSubscription>>(new Map());

  useEffect(() => {
    const subs = subsRef.current;
    if (hostRef.current !== host) {
      for (const entry of subs.values()) entry.cancel();
      subs.clear();
      hostRef.current = host;
      setByRun({});
    }

    const wanted = new Map<string, string>();
    for (const pair of lifecycleKey ? lifecycleKey.split("|") : []) {
      const sep = pair.lastIndexOf(":");
      if (sep > 0) wanted.set(pair.slice(0, sep), pair.slice(sep + 1));
    }

    const removed: string[] = [];
    for (const [id, entry] of subs) {
      if (!wanted.has(id)) {
        entry.cancel();
        subs.delete(id);
        removed.push(id);
      }
    }
    if (removed.length > 0) {
      setByRun((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const id of removed) {
          if (id in next) {
            delete next[id];
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    const start = (id: string, outcome: string, seen: Set<string>) => {
      let cancelled = false;
      const iter = host.runStream(id)[Symbol.asyncIterator]();
      const entry: RunStreamSubscription = {
        outcome,
        seen,
        cancel: () => {
          cancelled = true;
          void iter.return?.().catch(() => undefined);
        },
      };
      subs.set(id, entry);
      (async () => {
        while (!cancelled) {
          const next = await iter.next();
          if (cancelled || next.done) return;
          const event = next.value;
          const fingerprint = JSON.stringify(event);
          if (seen.has(fingerprint)) continue;
          seen.add(fingerprint);
          setByRun((prev) => {
            const list = prev[id] ?? [];
            return {
              ...prev,
              [id]: list.length >= LIMIT ? [...list.slice(1), event] : [...list, event],
            };
          });
        }
      })().catch(() => undefined);
    };

    for (const [id, outcome] of wanted) {
      const current = subs.get(id);
      if (!current) {
        start(id, outcome, new Set<string>());
      } else if (current.outcome !== outcome) {
        if (outcome === "running" || outcome === "waiting_human" || current.outcome === "missing") {
          current.cancel();
          start(id, outcome, current.seen);
        } else {
          current.outcome = outcome;
        }
      }
    }
  }, [host, lifecycleKey]);

  useEffect(
    () => () => {
      for (const entry of subsRef.current.values()) entry.cancel();
      subsRef.current.clear();
    },
    [],
  );

  return byRun;
}

/** Repository identity is part of every Git key so a project switch cannot reuse another repo's refs. */
export function useGitHistoryQuery() {
  const host = useHost();
  const project = useProject();
  return useQuery({
    queryKey: ["files", "git-history", project?.repoRoot],
    queryFn: async () => {
      const [branches, commits] = await Promise.all([
        host.gitBranches?.() ?? Promise.resolve([]),
        host.gitCommits?.(200) ?? Promise.resolve([]),
      ]);
      return {
        branches,
        commits,
        supported: Boolean(host.gitBranches && host.gitCommits && host.gitCommitChanges),
      };
    },
    enabled: Boolean(project?.repoRoot),
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
}

export function useGitCommitChangesQuery(hash: string | null) {
  const host = useHost();
  const project = useProject();
  return useQuery({
    queryKey: ["files", "git-commit", project?.repoRoot, hash],
    queryFn: () => host.gitCommitChanges?.(hash!) ?? Promise.resolve([]),
    enabled: Boolean(project?.repoRoot && hash),
  });
}

/** Read the selected ref independently so other branches cannot exhaust its history window. */
export function useGitBranchHistoryQuery(head: string | null) {
  const host = useHost();
  const project = useProject();
  return useQuery({
    queryKey: ["files", "git-branch-history", project?.repoRoot, head],
    queryFn: () => host.gitCommits?.(200, head!) ?? Promise.resolve([]),
    enabled: Boolean(project?.repoRoot && head),
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
}

const localActivityTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const localActivityWindow = () => {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - 29);
  from.setHours(0, 0, 0, 0);
  return { from: from.toISOString(), to: to.toISOString() };
};

/** One batch powers every Agent surface; failures remain visible to its store facade. */
export function useAgentSnapshotQuery(
  agentIds?: readonly string[],
  options: Omit<AgentActivityQuery, "agentIds"> = {},
) {
  const host = useHost(),
    root = useProject()?.repoRoot;
  const ids = agentIds ? [...new Set(agentIds)].sort() : undefined;
  const timeZone = options.timeZone ?? localActivityTimeZone();
  return useQuery({
    queryKey: [
      "agent-activity",
      "snapshot",
      root,
      ids ?? null,
      options.from ?? null,
      options.to ?? null,
      timeZone,
    ],
    enabled: Boolean(root),
    refetchInterval: 30_000,
    queryFn: () => {
      if (!root) throw new Error(msg("项目或工作已切换"));
      if (typeof host.agentActivitySnapshot !== "function")
        throw new Error(msg("当前 Host 不支持 Agent 活动，请更新后重试。"));
      const defaultWindow =
        options.from === undefined &&
        options.to === undefined &&
        timeZone === localActivityTimeZone()
          ? localActivityWindow()
          : {};
      return host.agentActivitySnapshot(
        { ...defaultWindow, ...options, timeZone, ...(ids ? { agentIds: ids } : {}) },
        root,
      );
    },
  });
}

/** History has its own anchored cursor and retains records older than the chart window. */
export function useAgentHistoryQuery(
  agentId: string,
  options: Omit<AgentActivityHistoryQuery, "agentIds" | "cursor"> = {},
) {
  const host = useHost(),
    root = useProject()?.repoRoot;
  const timeZone = options.timeZone ?? localActivityTimeZone();
  const purpose = options.purpose ?? "all",
    limit = options.limit ?? 20;
  return useInfiniteQuery({
    queryKey: [
      "agent-activity",
      "history",
      root,
      agentId,
      options.from ?? null,
      options.to ?? null,
      timeZone,
      purpose,
      limit,
    ],
    enabled: Boolean(root && agentId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => {
      if (!root) throw new Error(msg("项目或工作已切换"));
      if (typeof host.agentActivityHistory !== "function")
        throw new Error(msg("当前 Host 不支持 Agent 活动，请更新后重试。"));
      return host.agentActivityHistory(
        {
          ...options,
          agentIds: [agentId],
          timeZone,
          purpose,
          limit,
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        root,
      );
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

export function useProjectPeople() {
  const host = useHost();
  const root = useProject()?.repoRoot;
  return (
    useQuery({
      queryKey: ["people", root],
      queryFn: () => host.projectPeople(root!),
      enabled: Boolean(root),
    }).data ?? empty
  );
}

export function useChannelPins(channelId?: string): readonly ChannelPin[] {
  const host = useHost();
  const root = useProject()?.repoRoot;
  return (
    useQuery({
      queryKey: [...queryKey("channelPins"), root ?? null, channelId ?? null],
      queryFn: () =>
        host.channelPins ? host.channelPins(channelId, root) : Promise.resolve(empty),
      enabled: Boolean(root),
    }).data ?? empty
  );
}

export function usePersonalApps(projectId?: string): readonly PersonalAppView[] {
  const host = useHost();
  return (
    useQuery({
      queryKey: [...queryKey("personalApps"), projectId ?? null],
      queryFn: () => (host.personalApps ? host.personalApps(projectId) : Promise.resolve(empty)),
    }).data ?? empty
  );
}

export function useGlobalMemories(projectId?: string): readonly GlobalMemoryItem[] {
  const host = useHost();
  return (
    useQuery({
      queryKey: [...queryKey("memories"), projectId ?? null],
      queryFn: () =>
        host.globalMemories ? host.globalMemories(projectId) : Promise.resolve(empty),
    }).data ?? empty
  );
}

const emptyBoardResult: BoardReadResult = { entries: empty, latestSeq: 0 };

export function useBoardEntries(query?: BoardReadQuery): BoardReadResult {
  const host = useHost();
  const root = useProject()?.repoRoot;
  return (
    useQuery({
      queryKey: [
        ...queryKey("board"),
        "entries",
        root ?? null,
        query?.scopeType ?? null,
        query?.scopeId ?? null,
        query?.taskId ?? null,
        query?.excludeProgress ?? false,
        query?.sinceSeq ?? null,
        query?.limit ?? null,
      ],
      queryFn: async () => {
        if (!host.boardEntries) return emptyBoardResult;
        try {
          return await host.boardEntries(query);
        } catch {
          return emptyBoardResult;
        }
      },
      enabled: Boolean(root),
    }).data ?? emptyBoardResult
  );
}

export function useBoardClaims(channelId?: string): readonly BoardClaim[] {
  const host = useHost();
  const root = useProject()?.repoRoot;
  return (
    useQuery({
      queryKey: [...queryKey("board"), "claims", root ?? null, channelId ?? null],
      queryFn: async () => {
        if (!host.boardClaims) return empty;
        try {
          return await host.boardClaims(channelId);
        } catch {
          return empty;
        }
      },
      enabled: Boolean(root),
    }).data ?? empty
  );
}

export function usePluginApiCatalog(): PluginRuntimeApiCatalog | undefined {
  const host = useHost();
  return useQuery({
    queryKey: ["plugin-api-catalog"],
    queryFn: () =>
      host.pluginApiCatalog
        ? host.pluginApiCatalog()
        : Promise.resolve<PluginRuntimeApiCatalog>({
            version: "1.0.0",
            slots: [
              "sidebar-personal-app",
              "channel-pinned-tab",
              "channel-inspector",
              "global-page",
            ],
            hostMethods: [],
            guestGlobal: "window.alignApp",
            typesDts: "",
          }),
  }).data;
}
