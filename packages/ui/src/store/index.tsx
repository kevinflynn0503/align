import type { Host, WorkAssignee } from "@align/contracts";
import { notifications } from "@mantine/notifications";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { HostProvider, useHost, useProjectScope } from "../host/context.js";
import { useProjectInfo } from "../host/project-info.js";
import {
  useAgents,
  useProjectPeople,
  useAnnotations,
  useAreas,
  useBoardClaims,
  useBoardEntries,
  useChannelPins,
  useCoreLoading,
  useContextResourcesQuery,
  useGlobalMemories,
  useInbox,
  usePersonalApps,
  useProject,
  useReviews,
  useRuns,
  useRuntimes,
  useTables,
  useTasks,
  useWorkspaces,
  useOnboardingQuery,
  onboardingQueryKey,
} from "../host/queries.js";
import {
  toAgents,
  toAnnotations,
  toAttention,
  toNodes,
  toRuntimes,
  toTables,
  toTasks,
} from "../host/vm.js";
import { msg, useLang } from "../lib/i18n.js";

import { StoreCtx } from "./context.js";

import { mcpActions } from "./actions/mcp.js";
import { agentActions } from "./actions/agents.js";
import { areaActions } from "./actions/areas.js";
import { coordinatorActions } from "./actions/coordinator.js";
import { fileActions } from "./actions/files.js";
import { runActions } from "./actions/runs.js";
import { taskActions } from "./actions/tasks.js";
import { tableActions } from "./actions/tables.js";
import { workbenchActions } from "./actions/workbench.js";
import {
  type ActionCtx,
  type Actions,
  type Data,
  type Helpers,
  type Store,
  TABLE_FOR,
} from "./types.js";
import { draftKeys, navFromRoute, routeFromNav, useUi, withDraft, type WindowMode } from "./ui.js";
import { ViewMemory } from "./view-memory.js";
import { canonicalBodyPath } from "./work-body.js";
import { workType } from "./work-types.js";

export { TABLE_FOR } from "./types.js";
export type {
  Actions,
  AppChannelBinding,
  BoardClaim,
  BoardClaimInput,
  BoardEntry,
  BoardEntryKind,
  BoardPostInput,
  BoardReadQuery,
  BoardReadResult,
  BoardScopeType,
  ChannelPin,
  ChannelPinInput,
  ContextResource,
  Data,
  GlobalMemoryItem,
  Helpers,
  Location,
  Nav,
  NavigateOptions,
  Panel,
  PersonalAppPermission,
  PersonalAppSlot,
  PersonalAppView,
  PluginRuntimeApiCatalog,
  SaveGlobalMemoryInput,
  SavePersonalAppInput,
  Store,
  Tab,
  TaskView,
  UiState,
  WorkbenchRoute,
} from "./types.js";
export { useStore } from "./context.js";
export { canContain, workStateChoices, workStateLabel, workType } from "./work-types.js";
export {
  useBoardClaims,
  useBoardEntries,
  useChannelPins,
  useContextAssetQuery,
  useFileAtQuery,
  useGlobalMemories,
  usePersonalApps,
  usePluginApiCatalog,
  useReviewOf,
  useRuns,
  useWorkspaces,
  useFileContentQuery,
  useFileHistoryQuery,
} from "../host/queries.js";
export {
  useCoordinatorEvents,
  useCoordinatorRuns,
  useFileContent,
  useFileHistory,
  useLiveExecution,
  useTaskEvents,
  type AgentDispatchSlot,
  type LiveExecutionSnapshot,
  type LiveRunEntry,
  type LiveRunPhase,
} from "./hooks.js";

function useToast() {
  return useCallback(
    (message: string) =>
      notifications.show({ message, autoClose: 2400, withCloseButton: false, radius: "md" }),
    [],
  );
}

const emptyContext = [] as const;

function Inner({ children }: { children: ReactNode }) {
  const { lang } = useLang();
  const host = useHost();
  const client = useQueryClient();
  const { switchProject } = useProjectScope();
  const toast = useToast();
  const { loading, error: queryError } = useCoreLoading();
  const project = useProject();
  const areas = useAreas();
  const rawTasks = useTasks();
  const rawAgents = useAgents();
  const runs = useRuns();
  const workspaces = useWorkspaces();
  const inbox = useInbox();
  const rawTables = useTables();
  const rawAnnotations = useAnnotations();
  const rawContext = useContextResourcesQuery().data ?? emptyContext;
  const rawRuntimes = useRuntimes();
  const channelPins = useChannelPins();
  const personalApps = usePersonalApps(project?.id);
  const globalMemories = useGlobalMemories();
  const boardRead = useBoardEntries();
  const boardClaims = useBoardClaims();
  const projectInfo = useProjectInfo(project?.repoRoot);
  // the hook returns a fresh object each render; the view model below must only
  // rebuild when what is in it changes, or every screen effect re-runs per render
  const info = useMemo(
    () => projectInfo,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectInfo.recents, projectInfo.remoteUrl],
  );
  useReviews();

  const { ui, patch, navigation } = useUi();
  const viewMemory = useMemo(() => new ViewMemory(project?.repoRoot), [project?.repoRoot]);
  useEffect(() => {
    const open = new Set(ui.tabs.map((tab) => tab.id));
    for (const id of viewMemory.keys()) if (!open.has(id)) viewMemory.delete(id);
  }, [ui.tabs, viewMemory]);
  useEffect(() => {
    window.addEventListener("pagehide", viewMemory.flush);
    document.addEventListener("visibilitychange", viewMemory.flush);
    return () => {
      window.removeEventListener("pagehide", viewMemory.flush);
      document.removeEventListener("visibilitychange", viewMemory.flush);
      viewMemory.flush();
    };
  }, [viewMemory]);
  const [lastError, setLastError] = useState<string | null>(null);
  const [order, setOrderState] = useState<string[]>([]);
  const setOrder = useCallback(
    (ids: string[]) => setOrderState((prev) => (prev.join() === ids.join() ? prev : ids)),
    [],
  );

  // re-render once a minute so relative times stay honest
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const people = useProjectPeople();
  const coordinatorId = project?.coordinatorId ?? null;

  /*
   * The guided flow latches on the repository it started with: accepting the
   * coordinator's proposal fills the tree, and the last step — what was
   * written, and what to do with it — still has to be shown before the shell
   * takes over. It ends when the person leaves it, and only starts for a
   * repository with nothing to work with: no node under the project root, no
   * registered material and no Agent. A `.work` project that already has a
   * tree or material goes straight to the shell, where the 总负责 page says
   * how to get its first Agent.
   */
  const repoRoot = project?.repoRoot ?? null;
  const currentRoot = useRef(repoRoot);
  currentRoot.current = repoRoot;
  const onboardingQuery = useOnboardingQuery(repoRoot);
  const bareRepo =
    !loading &&
    repoRoot !== null &&
    rawAgents.filter((a) => !a.archived).length === 0 &&
    rawContext.every((resource) => resource.kind === "feedback") &&
    !areas.some((a) => workType(project?.workTypes, a.workType)?.role !== "project");
  const onboardingState = onboardingQuery.data?.state;
  const hasAgents = rawAgents.some((a) => !a.archived);

  /*
   * The window's mode is a stored value (`ui.storedMode`, kept with the rest of
   * the window's view state) that only explicit actions write: adding a new
   * project and the workbench banner enter the guide; finishing, "退出引导" and
   * forgetting the project leave it. Switching projects never touches it, and
   * the project's data never changes it afterwards.
   *
   * A window that has never stored a mode (first launch, cleared storage, a
   * window from before the mode existed) decides exactly once, from what the
   * repository looks like, and stores the answer.
   */
  const finishingFirstWork =
    onboardingState?.draft.step === "brief" ||
    onboardingState?.draft.step === "ready" ||
    onboardingState?.draft.intro === true ||
    // Back from first work to connect keeps the guide open; connect reuses this coordinator.
    Boolean(onboardingState?.draft.coordinatorAgentId);
  const firstSight =
    repoRoot !== null &&
    (onboardingState
      ? !onboardingState.flow.dismissed &&
        (!onboardingState.flow.configurationCompleted || onboardingState.draft.step === "ready") &&
        (!hasAgents || finishingFirstWork)
      : bareRepo);
  const modeKnown = ui.storedMode !== null || repoRoot === null;
  const modeSeedReady = !loading && !onboardingQuery.isPending;
  useEffect(() => {
    if (!modeKnown && modeSeedReady) patch({ storedMode: firstSight ? "guide" : "workbench" });
  }, [modeKnown, modeSeedReady, firstSight, patch]);
  const windowMode: WindowMode =
    repoRoot === null
      ? "none"
      : (ui.storedMode ?? (modeSeedReady && firstSight ? "guide" : "workbench"));
  const onboarding = windowMode === "guide";
  const unconfigured = repoRoot !== null && !loading && !hasAgents;

  // `order` is merged in below rather than built here: a screen publishes it
  // from an effect, so rebuilding tasks and helpers on every publish would
  // re-run that effect — and with two screens mounted across a view swap they
  // would republish against each other without end
  const data = useMemo<Omit<Data, "order">>(() => {
    void lang; // Reformat system labels only; Host records and view state keep their identity.
    const agents = toAgents(rawAgents, areas, rawRuntimes);
    const nodes = toNodes(areas);
    const tasks = toTasks(rawTasks, runs, workspaces, inbox, rawTables).sort((a, b) =>
      a.id < b.id ? 1 : -1,
    );
    const tables = toTables(rawTables);
    const contextResources = [...rawContext];
    const runtimes = toRuntimes(rawRuntimes);
    return {
      people,
      ready: !loading,
      booting:
        project === undefined || Boolean(repoRoot && (onboardingQuery.isPending || !modeKnown)),
      lastError: lastError ?? queryError ?? onboardingQuery.error?.message ?? null,
      project: project
        ? {
            id: project.id,
            name: project.name,
            repoRoot: project.repoRoot,
            ...(project.workTypes ? { workTypes: project.workTypes } : {}),
            checks: [...project.checks],
            defaultProvider: project.defaultProvider,
            coordinatorId,
            language: project.language,
            ...(project.turnIdleTimeoutMin !== undefined
              ? { turnIdleTimeoutMin: project.turnIdleTimeoutMin }
              : {}),
            ...(project.runMaxHours !== undefined ? { runMaxHours: project.runMaxHours } : {}),
            ...(project.maxParallelRuns !== undefined
              ? { maxParallelRuns: project.maxParallelRuns }
              : {}),
            ...(project.baseBranch !== undefined ? { baseBranch: project.baseBranch } : {}),
            ...(project.mergeStrategy !== undefined
              ? { mergeStrategy: project.mergeStrategy }
              : {}),
            ...(project.setup !== undefined ? { setup: [...project.setup] } : {}),
            ...(project.planning !== undefined ? { planning: project.planning } : {}),
            ...(info.remoteUrl !== undefined ? { remoteUrl: info.remoteUrl } : {}),
          }
        : null,
      windowMode,
      onboarding,
      unconfigured,
      recents: info.recents,
      canPickDirectory: host.pickDirectory !== undefined,
      agents,
      runtimes,
      nodes,
      tasks,
      tables,
      reqs: tables.find((t) => t.id === TABLE_FOR.reqs)?.rows ?? [],
      bugs: tables.find((t) => t.id === TABLE_FOR.bugs)?.rows ?? [],
      attention: toAttention(inbox, areas, coordinatorId),
      annotations: toAnnotations(rawAnnotations),
      contextResources,
      filePaths: [...new Set(contextResources.map((r) => r.path))],
      channelPins,
      personalApps,
      globalMemories,
      boardEntries: boardRead.entries,
      boardClaims,
    };
  }, [
    lang,
    rawAgents,
    areas,
    rawTasks,
    runs,
    workspaces,
    inbox,
    rawTables,
    rawContext,
    rawAnnotations,
    rawRuntimes,
    channelPins,
    personalApps,
    globalMemories,
    boardRead.entries,
    boardClaims,
    info,
    loading,
    project,
    coordinatorId,
    people,
    windowMode,
    onboarding,
    unconfigured,
    modeKnown,
    host,
    lastError,
    queryError,
    repoRoot,
    onboardingQuery.isPending,
    onboardingQuery.error,
  ]);

  const helpers = useMemo<Helpers>(() => {
    const agentMap = new Map(data.agents.map((a) => [a.id, a]));
    const nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
    const taskMap = new Map(data.tasks.map((t) => [t.id, t]));
    const usable = (value: WorkAssignee | null | undefined) =>
      value?.kind === "agent" && (!agentMap.has(value.id) || agentMap.get(value.id)?.archived)
        ? null
        : (value ?? null);
    return {
      agentById: (id) =>
        typeof id === "string"
          ? agentMap.get(id)
          : id?.kind === "agent"
            ? agentMap.get(id.id)
            : undefined,
      nodeById: (id) => nodeMap.get(id),
      ownerOf: (t) => {
        let assignment = usable(t.assignee);
        let inherited = false;
        let node = nodeMap.get(t.node);
        const seen = new Set<string>();
        while (!assignment && node && !seen.has(node.id)) {
          seen.add(node.id);
          assignment = usable(node.owner);
          inherited = Boolean(assignment);
          node = node.parent ? nodeMap.get(node.parent) : undefined;
        }
        const agentId = assignment?.kind === "agent" ? assignment.id : null;
        const label =
          assignment?.kind === "person"
            ? data.people.find((p) => p.id === assignment.id)?.name
            : agentId
              ? agentMap.get(agentId)?.name
              : "";
        return {
          assignment,
          agent: agentId ? agentMap.get(agentId) : undefined,
          inherited,
          label: label ?? "",
        };
      },
      nodePath: (id) => {
        const p: string[] = [];
        const seen = new Set<string>();
        let current: string | null = id;
        while (current && !seen.has(current)) {
          seen.add(current);
          const node = nodeMap.get(current);
          const task = taskMap.get(current);
          if (!node && !task) break;
          p.unshift(node?.title ?? task!.title);
          current = node ? node.parent : (task!.parent ?? task!.node);
        }
        return p;
      },
      taskById: (id) => taskMap.get(id),
      // what the node registered itself, plus the resources that name it as their owner
      contextFiles: (nodeId) => {
        const explicit = new Set(nodeMap.get(nodeId)?.docs ?? []);
        return [
          ...new Set(
            data.contextResources
              .filter(
                (resource) =>
                  resource.navigation !== false &&
                  (resource.ownerId === nodeId || explicit.has(resource.path)),
              )
              .map((resource) => resource.path),
          ),
        ];
      },
    };
  }, [data]);

  const run = useCallback(
    async (work: () => Promise<unknown>, ok?: string) => {
      try {
        await work();
        setLastError(null);
        if (ok) toast(ok);
      } catch (e) {
        const message = e instanceof Error && e.message ? e.message : msg("操作失败");
        setLastError(message);
        toast(message);
      }
    },
    [toast],
  );

  const ctx: ActionCtx = {
    host,
    client,
    switchProject,
    ui,
    data,
    helpers,
    raw: { inbox, annotations: rawAnnotations },
    patch,
    run,
    afterDelete: (landing) => (landing ? patch(landing) : nav.close()),
    toast,
  };

  const nav: Pick<
    Actions,
    | "go"
    | "setRoute"
    | "setView"
    | "openView"
    | "open"
    | "close"
    | "select"
    | "setOrder"
    | "retry"
    | "navigate"
    | "openFile"
    | "openNewTask"
    | "closeNewTask"
    | "finishOnboarding"
    | "setDraft"
    | "restartOnboarding"
    | "toast"
  > = {
    // Sidebar navigation changes the current tab. A separate tab is an explicit
    // action (⌘/Ctrl-click, middle click, or the + button), so switching screens
    // does not silently grow the tab strip.
    go: (n, options) => patch({ nav: n, panel: { kind: "none" } }, { tab: "current", ...options }),
    setRoute: (route, options) =>
      patch({ nav: navFromRoute(route), panel: { kind: "none" } }, { tab: "current", ...options }),
    setView: (view) => patch({ view }),
    openView: (view, options) => patch({ nav: "project", view }, { tab: "current", ...options }),
    open: (panel, options) =>
      patch(
        {
          ...(panel.kind === "task" ? { panel, selectedId: panel.id } : { panel }),
          ...(panel.kind !== "none" && (options?.newTab || options?.tab === "new")
            ? { nav: "detail" as const }
            : {}),
        },
        options,
      ),
    // closing is a move too: 后退 brings the panel back
    close: () =>
      ui.nav === "detail"
        ? navigation.canBack
          ? navigation.back()
          : navigation.closeTab(ui.activeTab)
        : patch({ panel: { kind: "none" } }),
    select: (selectedId) => patch({ selectedId }),
    setOrder,
    retry: () => {
      setLastError(null);
      void client.invalidateQueries();
    },
    navigate: (location, options) =>
      patch(typeof location === "function" ? (prev) => location(prev) : { ...location }, options),
    openFile: (file, options) => {
      const path = file.split("#")[0]!;
      if (/^\.work\/notes\/[^/]+\.(md|excalidraw\.json)$/.test(path)) {
        patch({ nav: "notes", file, panel: { kind: "none" } }, { tab: "current", ...options });
        return;
      }
      const owner = data.nodes.find(
        (node) => canonicalBodyPath(node, data.contextResources) === path,
      );
      if (owner) {
        patch(
          { nav: "detail", panel: { kind: "node", id: owner.id } },
          { tab: "current", ...options },
        );
        return;
      }
      patch({ nav: "file", file, panel: { kind: "none" } }, { tab: "current", ...options });
    },
    openNewTask: (node, draft, assignee) =>
      patch({
        newTaskOpen: true,
        newTaskNode: node ?? null,
        newTaskDraft: draft ?? "",
        newTaskAssignee: assignee ?? null,
        newTaskFrom: null,
      }),
    closeNewTask: () => patch({ newTaskOpen: false, newTaskAssignee: null, newTaskFrom: null }),
    finishOnboarding: async () => {
      if (!repoRoot) return;
      // The window leaves the guide at once; the record follows.
      // What was left in the guide's composer carries on in the coordinator's conversation.
      patch((prev) => {
        const guideKey = draftKeys.guide(project?.id);
        const carried = prev.drafts[guideKey] ?? "";
        const drafts = withDraft(prev.drafts, guideKey, "");
        return {
          storedMode: "workbench",
          nav: "project",
          view: "tree",
          panel: { kind: "none" },
          drafts: carried ? withDraft(drafts, draftKeys.coordinator(project?.id), carried) : drafts,
        };
      });
      try {
        const current = await host.readOnboarding(repoRoot);
        const view = current.state?.flow.dismissed
          ? current
          : await host.saveOnboarding(
              {
                expectedRevision: current.revision,
                flow: { dismissed: true, configurationCompleted: true },
              },
              repoRoot,
            );
        client.setQueryData(onboardingQueryKey(repoRoot), view);
        if (currentRoot.current !== repoRoot) return;
        patch({
          storedMode: "workbench",
          nav: "project",
          view: "tree",
          panel: { kind: "none" },
        });
      } catch (error) {
        toast(error instanceof Error ? error.message : String(error));
        await onboardingQuery.refetch();
        throw error;
      }
    },
    setDraft: (key, text) => patch((prev) => ({ drafts: withDraft(prev.drafts, key, text) })),
    restartOnboarding: async () => {
      if (!repoRoot) return;
      try {
        const view = await host.saveOnboarding(
          {
            expectedRevision: onboardingQuery.data?.revision ?? null,
            draft: { step: "welcome", intro: true },
            flow: { dismissed: false, configurationCompleted: false, skipped: false },
          },
          repoRoot,
        );
        client.setQueryData(onboardingQueryKey(repoRoot), view);
        if (currentRoot.current !== repoRoot) return;
        patch({ storedMode: "guide", panel: { kind: "none" } });
      } catch (error) {
        toast(error instanceof Error ? error.message : String(error));
        await onboardingQuery.refetch();
        throw error;
      }
    },
    toast,
  };

  // actions close over the latest data on purpose; the object is rebuilt with each render anyway
  const actions: Actions = {
    ...nav,
    ...runActions(ctx),
    ...taskActions(ctx),
    ...tableActions(ctx),
    ...fileActions(ctx),
    ...areaActions(ctx),
    ...agentActions(ctx),
    ...mcpActions(ctx),
    ...coordinatorActions(ctx),
    ...workbenchActions(ctx),
  };

  const route = useMemo(() => routeFromNav(ui.nav), [ui.nav]);
  const chatDraftKey =
    windowMode === "guide" ? draftKeys.guide(project?.id) : draftKeys.coordinator(project?.id);
  const value: Store = {
    ...ui,
    ...data,
    order,
    ...actions,
    chatDraft: ui.drafts[chatDraftKey] ?? "",
    setChatDraft: (text) => actions.setDraft(chatDraftKey, text),
    route,
    helpers,
    navigation,
    viewMemory,
  };
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function StoreProvider({ host, children }: { host: Host; children: ReactNode }) {
  return (
    <HostProvider host={host}>
      <Inner>{children}</Inner>
    </HostProvider>
  );
}
