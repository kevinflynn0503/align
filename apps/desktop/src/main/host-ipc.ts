import type { Host, PickedPdfMaterial } from "@align/contracts";
import { HOST_METHOD_SET } from "@align/contracts";
import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from "electron";

/**
 * Host methods the renderer may call by name: the one list in
 * `@align/contracts`, which a `tsc` error keeps equal to `keyof Host` minus the
 * members that have a channel of their own (`subscribe`/`runStream`) and the
 * ones the shell answers itself. This was a hand-kept copy of that list, and an
 * entry missing here silently removed a feature from the packaged app while it
 * kept working in the development browser, which is how 共同理解 went missing.
 */
export const CALLABLE: ReadonlySet<string> = HOST_METHOD_SET;

/**
 * The renderer's Host is whatever `hostFor` resolves to for the window that
 * called: the in-process one in development, an `RpcClient` onto the Host
 * process otherwise. Every window has a session of its own, so `openProject`
 * moves that window and no other. A Host that cannot be reached rejects every
 * call with the reason, which is what the window shows. Change notifications
 * are fanned out where the session is made (`sessions.ts`), because they have
 * to be re-attached after a reconnect.
 */
export function registerHostIpc(
  hostFor: (sender: Electron.WebContents) => Promise<Host>,
  hooks: {
    onProjectOpened: (senderId: number, root: string, host: Host) => Promise<void>;
    pickDirectory: (win: BrowserWindow | null) => Promise<string | null>;
    pickSkillArchive: (win: BrowserWindow | null) => Promise<string | null>;
    pickPdfMaterial: (win: BrowserWindow | null) => Promise<PickedPdfMaterial | null>;
    /** Opens a second window on `root` (32 §9, 多窗口). */
    openWindow: (root: string) => Promise<void>;
  },
): void {
  const projectIntents = new WeakMap<Electron.WebContents, number>();
  ipcMain.handle("host:call", async (event, method: string, args: unknown[]) => {
    if (!CALLABLE.has(method)) throw new Error(`host method not allowed: ${method}`);
    const intent = method === "openProject" ? (projectIntents.get(event.sender) ?? 0) + 1 : null;
    if (intent !== null) projectIntents.set(event.sender, intent);
    const host = await hostFor(event.sender);
    const assertCurrent = () => {
      if (intent !== null && projectIntents.get(event.sender) !== intent)
        throw new Error("Project selection was superseded");
    };
    assertCurrent();
    const fn = host[method as keyof Host] as (...a: unknown[]) => Promise<unknown>;
    const result = await fn.apply(host, args);
    assertCurrent();
    if (method === "openProject")
      await hooks.onProjectOpened(event.sender.id, String(args[0]), host);
    return result;
  });

  ipcMain.handle("host:pick-directory", (event) =>
    hooks.pickDirectory(BrowserWindow.fromWebContents(event.sender)),
  );
  ipcMain.handle("host:pick-skill-archive", (event) =>
    hooks.pickSkillArchive(BrowserWindow.fromWebContents(event.sender)),
  );
  ipcMain.handle("host:pick-pdf-material", (event) =>
    hooks.pickPdfMaterial(BrowserWindow.fromWebContents(event.sender)),
  );

  ipcMain.handle("window:open-project", (_event, root: string) => hooks.openWindow(String(root)));

  const streams = new Map<string, AbortController>();
  ipcMain.handle(
    "host:stream:start",
    (event: IpcMainInvokeEvent, streamId: string, runId: string) => {
      const controller = new AbortController();
      streams.set(streamId, controller);
      const sender = event.sender;
      void (async () => {
        try {
          const host = await hostFor(sender);
          for await (const e of host.runStream(runId)) {
            if (controller.signal.aborted || sender.isDestroyed()) return;
            sender.send("host:stream:event", streamId, e);
          }
          if (!sender.isDestroyed()) sender.send("host:stream:end", streamId);
        } catch (error) {
          if (!sender.isDestroyed())
            sender.send("host:stream:end", streamId, (error as Error).message);
        } finally {
          streams.delete(streamId);
        }
      })();
    },
  );
  ipcMain.handle("host:stream:stop", (_event, streamId: string) => {
    streams.get(streamId)?.abort();
    streams.delete(streamId);
  });
}
