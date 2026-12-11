import { useCallback, useEffect, useMemo, useReducer } from "react";

/*
 * Single-stage navigation state for Align: one active location with
 * back/forward history and centered detail panels — no browser tab strip.
 */

export type Nav =
  | `agent:${string}`
  | `conversation:${string}`
  | "project"
  | `project:${string}`
  | `channel:${string}`
  | "apps"
  | `app:${string}`
  | `personal-app:${string}`
  | "memories"
  | "ui-kit"
  | "skills"
  | `skill:${string}`
  | "mcp"
  | "chat"
  | "desk"
  | "detail"
  | "notes"
  | "code"
  | "agents"
  | "file"
  | "settings";

export type WorkbenchRoute =
  | { screen: "personal-app"; appId: string }
  | { screen: "apps" }
  | { screen: "channel"; channelId: string }
  | { screen: "project"; projectId?: string | undefined }
  | { screen: "memories" }
  | { screen: "ui-kit" }
  | {
      screen: string;
      appId?: string | undefined;
      channelId?: string | undefined;
      projectId?: string | undefined;
    };

export function routeFromNav(nav: Nav): WorkbenchRoute {
  if (nav.startsWith("personal-app:")) return { screen: "personal-app", appId: nav.slice(13) };
  if (nav.startsWith("app:")) return { screen: "personal-app", appId: nav.slice(4) };
  if (nav === "apps") return { screen: "apps" };
  if (nav.startsWith("channel:")) return { screen: "channel", channelId: nav.slice(8) };
  if (nav.startsWith("project:")) return { screen: "project", projectId: nav.slice(8) };
  if (nav === "project") return { screen: "project" };
  if (nav === "memories") return { screen: "memories" };
  if (nav === "ui-kit") return { screen: "ui-kit" };
  return { screen: nav };
}

export function navFromRoute(route: WorkbenchRoute): Nav {
  if (route.screen === "personal-app" && route.appId) return `personal-app:${route.appId}`;
  if (route.screen === "apps") return "apps";
  if (route.screen === "channel" && route.channelId) return `channel:${route.channelId}`;
  if (route.screen === "project") return route.projectId ? `project:${route.projectId}` : "project";
  if (route.screen === "memories") return "memories";
  if (route.screen === "ui-kit") return "ui-kit";
  return route.screen as Nav;
}

/**
 * What the whole window shows: no project, the first-run guide, or the workbench.
 * `none` is simply "no project is open"; the other two are stored and only an
 * explicit action ever changes them — never project data.
 */
export type WindowMode = "none" | "guide" | "workbench";
export type StoredMode = Exclude<WindowMode, "none">;

export type TaskView = "board" | "list" | "table" | "tree";

export type Panel =
  | { kind: "none" }
  | {
      kind: "task";
      id: string;
      tab: "detail" | "chat";
      pane?: "detail" | "diff" | "chat";
      runId?: string;
    }
  | { kind: "node"; id: string };

export interface Location {
  nav: Nav;
  view: TaskView;
  file: string | null;
  panel: Panel;
}

export interface Tab {
  id: string;
  history: Location[];
  index: number;
  fresh?: boolean;
}

export interface UiState extends Location {
  tabs: Tab[];
  activeTab: string;
  recentTabs: string[];
  selectedId: string | null;
  newTaskOpen: boolean;
  newTaskNode: string | null;
  newTaskDraft: string;
  newTaskAssignee: string | null;
  newTaskFrom: string | null;
  /**
   * Unsent composer text, one entry per conversation (`draftKeys`). A draft written for one
   * conversation is never read by another composer.
   */
  drafts: Record<string, string>;
  /** `null` until the window has decided once; then guide or workbench, per window. */
  storedMode: StoredMode | null;
}

export type UiPatch = Partial<UiState> | ((prev: UiState) => Partial<UiState>);

export interface NavigateOptions {
  newTab?: boolean;
  replace?: boolean;
  tab?: "current" | "reuse" | "new";
}

type Action =
  | { type: "patch"; patch: UiPatch; options?: NavigateOptions }
  | { type: "back" }
  | { type: "forward" }
  | { type: "newTab"; location?: Partial<Location> }
  | { type: "closeTab"; id: string }
  | { type: "switchTab"; id: string };

const UI_KEY = "align.ui";
const MAX_HISTORY = 60;
const MAIN_TAB_ID = "main";
const HOME: Location = { nav: "project", view: "tree", file: null, panel: { kind: "none" } };
const LOCATION_KEYS = ["nav", "view", "file", "panel"] as const;

function samePanel(a: Panel, b: Panel): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "none" || b.kind === "none") return true;
  if (a.kind === "task" && b.kind === "task")
    return a.id === b.id && a.tab === b.tab && a.pane === b.pane && a.runId === b.runId;
  return a.id === (b as { id: string }).id;
}

function sameLocation(a: Location, b: Location): boolean {
  return a.nav === b.nav && a.view === b.view && a.file === b.file && samePanel(a.panel, b.panel);
}

function locationOf(state: Location): Location {
  return { nav: state.nav, view: state.view, file: state.file, panel: state.panel };
}

interface Stored {
  location?: Location;
  tabs?: { id?: string; location: Location }[];
  activeTab?: number;
  drafts?: unknown;
  mode?: unknown;
}

function restoredPanel(panel: Panel | undefined): Panel {
  if (panel?.kind === "node" && typeof panel.id === "string") return { kind: "node", id: panel.id };
  if (
    panel?.kind === "task" &&
    typeof panel.id === "string" &&
    (panel.tab === "detail" || panel.tab === "chat")
  ) {
    return {
      kind: "task",
      id: panel.id,
      tab: panel.tab,
      ...(typeof panel.runId === "string" && panel.runId ? { runId: panel.runId } : {}),
      ...(panel.pane === "detail" || panel.pane === "diff" || panel.pane === "chat"
        ? { pane: panel.pane }
        : {}),
    };
  }
  return { kind: "none" };
}

/** Migrate retired legacy routes cleanly without touching project files. */
function restoredNav(nav: unknown): Nav {
  const value = typeof nav === "string" ? nav : "";
  if (
    value === "chat" ||
    value === "desk" ||
    value === "project" ||
    value.startsWith("project:") ||
    value.startsWith("channel:") ||
    value === "apps" ||
    value.startsWith("app:") ||
    value.startsWith("personal-app:") ||
    value === "memories" ||
    value === "ui-kit" ||
    value === "skills" ||
    value.startsWith("skill:") ||
    value === "mcp" ||
    value === "detail" ||
    value === "notes" ||
    value === "code" ||
    value === "agents" ||
    value.startsWith("agent:") ||
    value.startsWith("conversation:") ||
    value === "file" ||
    value === "settings"
  ) {
    return value as Nav;
  }
  if (value === "squads" || value.startsWith("squad:")) return "agents";
  if (value === "agents:skills") return "skills";
  if (value === "agents:mcp") return "mcp";
  if (value === "runtimes" || value === "statistics" || value === "agents:usage") return "settings";
  return "project";
}

/**
 * One key per conversation scenario. A composer reads and writes only its own key, so text
 * left for the project's coordinator (the sidebar's "+" opens it with a starter) cannot turn
 * up in the guide's composer or in a channel's.
 */
export const draftKeys = {
  /** The coordinator conversation of a project; the project page's floating composer is the same one. */
  coordinator: (projectId: string | undefined) => `coordinator:${projectId ?? ""}`,
  /** The first-run guide's own conversation. */
  guide: (projectId: string | undefined) => `guide:${projectId ?? ""}`,
  /** One channel's conversation pane. */
  channel: (projectId: string | undefined, channelId: string) =>
    `channel:${projectId ?? ""}:${channelId}`,
};

function restoredDrafts(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== "",
    ),
  );
}

/** `drafts` with `key` set; an empty text removes the entry so the map stays small. */
export function withDraft(
  drafts: Record<string, string>,
  key: string,
  text: string,
): Record<string, string> {
  if ((drafts[key] ?? "") === text) return drafts;
  const { [key]: _gone, ...rest } = drafts;
  return text === "" ? rest : { ...rest, [key]: text };
}

function stored(): {
  location: Location;
  drafts: Record<string, string>;
  storedMode: StoredMode | null;
  fresh: boolean;
} | null {
  try {
    const raw = localStorage.getItem(UI_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Stored> & Partial<Location>;
    const candidate =
      v.location ??
      (Array.isArray(v.tabs) && v.tabs.length > 0
        ? v.tabs[Math.min(Math.max(0, v.activeTab ?? 0), v.tabs.length - 1)]?.location
        : v.nav
          ? {
              nav: v.nav,
              view: v.view ?? "tree",
              file: v.file ?? null,
              panel: { kind: "none" as const },
            }
          : undefined);
    if (!candidate) return null;
    const panel =
      candidate.nav === "detail" ? restoredPanel(candidate.panel) : { kind: "none" as const };
    const nav =
      candidate.nav === "detail" && panel.kind === "none" ? "project" : restoredNav(candidate.nav);
    return {
      location: {
        nav,
        view: "tree",
        file: typeof candidate.file === "string" ? candidate.file : null,
        panel,
      },
      drafts: restoredDrafts(v.drafts),
      storedMode: v.mode === "guide" || v.mode === "workbench" ? v.mode : null,
      fresh: false,
    };
  } catch {
    return null;
  }
}

function initialUi(): UiState {
  const saved = stored();
  const initialLocation = saved?.location ?? HOME;
  const tab: Tab = {
    id: MAIN_TAB_ID,
    history: [initialLocation],
    index: 0,
    ...(saved ? {} : { fresh: true }),
  };
  return {
    ...initialLocation,
    tabs: [tab],
    activeTab: MAIN_TAB_ID,
    recentTabs: [MAIN_TAB_ID],
    selectedId: null,
    newTaskOpen: false,
    newTaskNode: null,
    newTaskDraft: "",
    newTaskAssignee: null,
    newTaskFrom: null,
    drafts: saved?.drafts ?? {},
    storedMode: saved?.storedMode ?? null,
  };
}

function push(tab: Tab, location: Location, replace: boolean): Tab {
  const current = tab.history[tab.index]!;
  if (sameLocation(current, location)) {
    return tab.fresh ? { id: tab.id, history: tab.history, index: tab.index } : tab;
  }
  if (replace || (tab.fresh && tab.history.length === 1)) {
    const history = tab.history.slice();
    history[tab.index] = location;
    return { id: tab.id, history, index: tab.index };
  }
  const history = [...tab.history.slice(0, tab.index + 1), location].slice(-MAX_HISTORY);
  return { id: tab.id, history, index: history.length - 1 };
}

function reduce(prev: UiState, action: Action): UiState {
  const currentTab = prev.tabs[0]!;
  switch (action.type) {
    case "patch": {
      const patch = typeof action.patch === "function" ? action.patch(prev) : action.patch;
      const next = { ...prev, ...patch };
      if (!LOCATION_KEYS.some((key) => key in patch)) return next;
      const target = locationOf(next);
      const updated = push(currentTab, target, Boolean(action.options?.replace));
      return {
        ...next,
        tabs: [updated],
        activeTab: MAIN_TAB_ID,
        recentTabs: [MAIN_TAB_ID],
        ...updated.history[updated.index]!,
      };
    }
    case "back":
    case "forward": {
      const index = action.type === "back" ? currentTab.index - 1 : currentTab.index + 1;
      if (index < 0 || index >= currentTab.history.length) return prev;
      const updated = { ...currentTab, index };
      return {
        ...prev,
        tabs: [updated],
        ...updated.history[index]!,
      };
    }
    case "newTab": {
      const target = { ...HOME, ...action.location };
      const updated = push(currentTab, target, false);
      return {
        ...prev,
        tabs: [updated],
        ...updated.history[updated.index]!,
      };
    }
    case "closeTab": {
      const updated: Tab = { id: MAIN_TAB_ID, history: [HOME], index: 0, fresh: true };
      return { ...prev, tabs: [updated], ...HOME };
    }
    case "switchTab":
      return prev;
  }
}

export interface UiNavigation {
  back(): void;
  forward(): void;
  canBack: boolean;
  canForward: boolean;
  newTab(location?: Partial<Location>): void;
  closeTab(id: string): void;
  switchTab(id: string): void;
}

export function useUi(): {
  ui: UiState;
  patch: (p: UiPatch, options?: NavigateOptions) => void;
  navigation: UiNavigation;
} {
  const [ui, dispatch] = useReducer(reduce, undefined, initialUi);
  const patch = useCallback(
    (p: UiPatch, options?: NavigateOptions) =>
      dispatch(options ? { type: "patch", patch: p, options } : { type: "patch", patch: p }),
    [],
  );
  const active = ui.tabs[0]!;
  const canBack = active.index > 0;
  const canForward = active.index < active.history.length - 1;
  const navigation = useMemo<UiNavigation>(
    () => ({
      back: () => dispatch({ type: "back" }),
      forward: () => dispatch({ type: "forward" }),
      canBack,
      canForward,
      newTab: (location) => dispatch(location ? { type: "newTab", location } : { type: "newTab" }),
      closeTab: (id) => dispatch({ type: "closeTab", id }),
      switchTab: (id) => dispatch({ type: "switchTab", id }),
    }),
    [canBack, canForward],
  );
  useEffect(() => {
    try {
      const location = ui.tabs[0]!.history[ui.tabs[0]!.index]!;
      const data: Stored = {
        ...(Object.keys(ui.drafts).length > 0 ? { drafts: ui.drafts } : {}),
        ...(ui.storedMode ? { mode: ui.storedMode } : {}),
        location: {
          ...location,
          panel: location.nav === "detail" ? location.panel : { kind: "none" },
        },
      };
      localStorage.setItem(UI_KEY, JSON.stringify(data));
    } catch {
      // a sandbox without storage: the choice lasts this session
    }
  }, [ui.tabs, ui.drafts, ui.storedMode]);
  return { ui, patch, navigation };
}
