import type { Host, HostConnectionState } from "@align/contracts";
import { app, BrowserWindow, type WebContents } from "electron";

import { connect, hostService, type Connected } from "./host-process.js";
import { showNotification, watchNotifications } from "./notify.js";
import { desktopSettings } from "./settings.js";

/**
 * Windows, sessions and repositories (docs/product/32 §4.4 rule 6). One
 * window is one Host session; a session is on one repository at a time; the
 * Host behind them all serves as many repositories as there are windows.
 * Changes and Run events therefore go to the window whose session produced
 * them, and closing a window ends its session — not the project, which the
 * Host keeps until nothing is attached to it and nothing is running.
 */

interface Session {
  readonly connection: Connected;
  readonly contents: WebContents;
  /** Stops forwarding this session's changes to its window. */
  readonly off: () => void;
  root: string | null;
  /** Set while this window is the one announcing its project (see below). */
  stopWatching: (() => void) | null;
  inbox: number;
  readonly epoch: number;
}

const sessions = new Map<number, Session>();
const pending = new Map<number, Promise<Host>>();
/** Where a window is going before its renderer has asked for anything. */
const intents = new Map<number, string>();
/** Per-window project scope retained across a transport loss, never a global fallback. */
const recoveries = new Map<number, string>();
const epochs = new Map<number, number>();
const connectionStates = new Map<number, HostConnectionState>();
const destroyHooks = new Set<number>();

export interface SessionHooks {
  /** Remembers the repository so the next launch reopens it. */
  remember(root: string): Promise<void>;
  /** The repository a brand-new window falls back to, if any. */
  lastProject(): Promise<string | null>;
}

let hooks: SessionHooks = { remember: async () => undefined, lastProject: async () => null };
let remembering: Promise<void> = Promise.resolve();

function remember(root: string): Promise<void> {
  const write = hooks.remember;
  const next = remembering.then(() => write(root));
  remembering = next.catch(() => undefined);
  return next;
}

export function configureSessions(next: SessionHooks): void {
  hooks = next;
}

/** `openProjectWindow` says where the window is headed before it loads. */
export function intendProject(contentsId: number, root: string): void {
  intents.set(contentsId, root);
}

/**
 * This window's Host, made on first use. A failed attempt is forgotten, so the
 * next call starts (or finds) a Host again.
 */
export function hostFor(contents: WebContents): Promise<Host> {
  const id = contents.id;
  const existing = pending.get(id);
  if (existing) return existing;
  if (!destroyHooks.has(id)) {
    destroyHooks.add(id);
    contents.once("destroyed", () => disposeSession(id));
  }
  const epoch = (epochs.get(id) ?? 0) + 1;
  epochs.set(id, epoch);
  signal(id, contents, {
    status: "connecting",
    repoRoot: recoveries.get(id) ?? null,
    retryable: true,
    reason: null,
    epoch,
  });
  const started = connect()
    .then(async (connection) => {
      const session: Session = {
        connection,
        contents,
        off: connection.host.subscribe((change) => {
          if (!contents.isDestroyed()) contents.send("host:change", change);
          if (change.collection === "inbox") void refresh(id);
        }),
        root: null,
        stopWatching: null,
        inbox: 0,
        epoch,
      };
      sessions.set(id, session);
      connection.onLost((reason) => loseSession(id, session, reason));
      // The window may have gone while we were connecting.
      if (contents.isDestroyed()) {
        disposeSession(id);
        return connection.host;
      }
      await openFirstProject(id, session);
      if (sessions.get(id) !== session) throw new Error("Host connection changed while opening");
      signal(id, contents, {
        status: "ready",
        repoRoot: sessions.get(id)?.root ?? null,
        retryable: false,
        reason: null,
        epoch,
      });
      return connection.host;
    })
    .catch((error: Error) => {
      if (epochs.get(id) !== epoch) throw error;
      pending.delete(id);
      if (connectionStates.get(id)?.status !== "disconnected")
        signal(id, contents, {
          status: "disconnected",
          repoRoot: recoveries.get(id) ?? null,
          retryable: hostService.desiredRunning,
          reason: error.message,
          epoch,
        });
      throw error;
    });
  pending.set(id, started);
  return started;
}

/** Where a fresh window starts: the repository it was opened for, else the last one. */
async function openFirstProject(id: number, session: Session): Promise<void> {
  const intended = intents.get(id);
  const recovered = recoveries.get(id);
  const exact = intended ?? recovered;
  const root = exact ?? (await hooks.lastProject().catch(() => null));
  intents.delete(id);
  if (!root) return;
  if (exact) recoveries.set(id, root);
  try {
    await session.connection.host.openProject(root);
    if (sessions.get(id) !== session) throw new Error("Host connection changed while opening");
    session.root = root;
    recoveries.delete(id);
    claimAnnouncing();
    await remember(root);
  } catch (error) {
    if (exact) {
      if (sessions.get(id) === session) dropSession(id, true);
      throw error;
    }
    if (sessions.get(id) !== session) throw error;
    recoveries.delete(id);
    // The folder is gone, or this is a first launch: the renderer shows the
    // first-run flow and the window is otherwise fine.
  }
}

/** Called after any `openProject`, whoever asked for it. */
export async function noteProject(id: number, root: string, host: Host): Promise<void> {
  const session = sessions.get(id);
  if (session?.connection.host !== host) throw new Error("Host connection changed while opening");
  session.root = root;
  recoveries.delete(id);
  signal(id, session.contents, {
    status: "ready",
    repoRoot: root,
    retryable: false,
    reason: null,
    epoch: session.epoch,
  });
  claimAnnouncing();
  await remember(root);
}

export function disposeSession(id: number): void {
  dropSession(id, false);
  pending.delete(id);
  intents.delete(id);
  recoveries.delete(id);
  connectionStates.delete(id);
  epochs.delete(id);
  destroyHooks.delete(id);
  claimAnnouncing();
  void badge();
}

function loseSession(id: number, session: Session, reason: string): void {
  if (sessions.get(id) !== session) return;
  if (session.root) recoveries.set(id, session.root);
  dropSession(id, true);
  pending.delete(id);
  signal(id, session.contents, {
    status: "disconnected",
    repoRoot: session.root,
    retryable: hostService.desiredRunning,
    reason,
    epoch: session.epoch,
  });
  claimAnnouncing();
  void badge();
}

function dropSession(id: number, preserveRoot: boolean): void {
  const session = sessions.get(id);
  sessions.delete(id);
  if (!session) return;
  if (preserveRoot && session.root) recoveries.set(id, session.root);
  session.off();
  session.stopWatching?.();
  session.connection.dispose();
}

function signal(
  id: number,
  contents: WebContents,
  value: Omit<HostConnectionState, "changedAt">,
): void {
  const state = { ...value, changedAt: new Date().toISOString() };
  connectionStates.set(id, state);
  if (!contents.isDestroyed()) contents.send("host:connection", state);
}

export function connectionState(id: number): HostConnectionState {
  return (
    connectionStates.get(id) ?? {
      status: "connecting",
      repoRoot: recoveries.get(id) ?? intents.get(id) ?? null,
      retryable: true,
      reason: null,
      epoch: epochs.get(id) ?? 0,
      changedAt: new Date(0).toISOString(),
    }
  );
}

export function disposeAllSessions(): void {
  for (const id of [...sessions.keys()]) disposeSession(id);
}

/**
 * Notifications are per repository, not per window: the first window on a
 * repository announces it, and if that window goes another one picks it up.
 */
function claimAnnouncing(): void {
  const taken = new Set<string>();
  for (const session of sessions.values()) {
    if (!session.stopWatching) continue;
    if (session.root && !taken.has(session.root)) {
      taken.add(session.root);
      continue;
    }
    session.stopWatching();
    session.stopWatching = null;
  }
  for (const session of sessions.values()) {
    if (session.stopWatching || !session.root || taken.has(session.root)) continue;
    taken.add(session.root);
    session.stopWatching = watchNotifications(session.connection.host, {
      enabled: () => desktopSettings().notifications,
      focused: () => BrowserWindow.getAllWindows().some((win) => win.isFocused()),
      show: showNotification,
    });
  }
}

/** The dock badge is "how many things need me", counted once per repository. */
async function refresh(id: number): Promise<void> {
  const session = sessions.get(id);
  if (!session) return;
  session.inbox = await session.connection.host
    .inbox()
    .then((items) => items.length)
    .catch(() => session.inbox);
  await badge();
}

async function badge(): Promise<void> {
  const perRoot = new Map<string, number>();
  for (const session of sessions.values()) perRoot.set(session.root ?? "", session.inbox);
  const total = [...perRoot.values()].reduce((sum, n) => sum + n, 0);
  if (process.platform === "darwin") app.dock?.setBadge(total ? String(total) : "");
  else app.setBadgeCount(total);
}
