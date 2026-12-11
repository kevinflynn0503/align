import type { Host } from "@align/contracts";
import { BrowserWindow, Notification } from "electron";

/*
 * Native notifications (33 §7 E11). `Change` only names a collection, so what
 * is new is found by diffing the Inbox ids and the tasks that sit in `review`
 * against what was there last time. Nothing pops up while a window has focus —
 * the screen is already saying it — and clicking one brings the window back.
 */

/** Two things are worth interrupting someone for; the body is the item itself. */
const TITLE = { inbox: "等你处理", review: "待审查" } as const;

type Kind = keyof typeof TITLE;

export interface NotifyDeps {
  /** The desktop setting; off means the whole watcher stays quiet. */
  enabled(): boolean;
  focused(): boolean;
  show(title: string, body: string): void;
}

export function watchNotifications(host: Host, deps: NotifyDeps): () => void {
  const seen: { [K in Kind]: Set<string> } = { inbox: new Set(), review: new Set() };
  let primed = false;

  const current = async (): Promise<{ [K in Kind]: [string, string][] }> => {
    const [inbox, tasks] = await Promise.all([host.inbox(), host.tasks()]);
    return {
      inbox: inbox.map((i) => [i.id, i.title]),
      review: tasks.filter((t) => t.status === "review").map((t) => [t.id, t.title]),
    };
  };

  /** One pass over both lists; `announce` is false for the very first read. */
  const pass = async (announce: boolean): Promise<void> => {
    const now = await current();
    for (const kind of ["inbox", "review"] as const) {
      const fresh = now[kind].filter(([id]) => !seen[kind].has(id));
      seen[kind] = new Set(now[kind].map(([id]) => id));
      if (!announce || !deps.enabled() || deps.focused()) continue;
      for (const [, body] of fresh) deps.show(TITLE[kind], body);
    }
  };

  void pass(false)
    .catch(() => undefined)
    .then(() => (primed = true));

  return host.subscribe((change) => {
    if (change.collection !== "inbox" && change.collection !== "tasks") return;
    void pass(primed).catch(() => undefined);
  });
}

/** Shows one notification whose click brings a window forward. */
export function showNotification(title: string, body: string): void {
  // Background runs (automated journeys) post nothing to the person's screen.
  if (!Notification.isSupported() || process.env.ALIGN_BACKGROUND === "1") return;
  const notification = new Notification({ title, body });
  notification.on("click", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  notification.show();
}
