import type {
  HostServiceAction,
  HostServiceStatus,
  HostServiceReceipt,
  HostServiceLog,
} from "@align/contracts";
import { useCallback, useEffect, useRef, useState } from "react";

/*
 * The few choices the desktop shell owns rather than the Host: they arrive on
 * `window.alignDesktop`, which the Electron preload exposes and a browser
 * build does not. Everything here is therefore optional — a screen that offers
 * one of these settings renders nothing when the bridge is absent.
 */

export interface DesktopSettings {
  /** Native notifications for 等你处理 and 待审查. */
  notifications: boolean;
  /** Whether closing the desktop app also stops its independently running Host. */
  stopHostOnQuit?: boolean;
}

export interface DesktopBridge {
  hostServiceStatus?(): Promise<HostServiceStatus>;
  controlHostService?(action: HostServiceAction): Promise<HostServiceReceipt>;
  hostServiceLog?(): Promise<HostServiceLog>;
  settings(): Promise<DesktopSettings>;
  setSettings(patch: Partial<DesktopSettings>): Promise<DesktopSettings>;
  setWindowMode?(mode: "onboarding" | "workbench"): Promise<void>;
  /** Shows a file a Run keeps in the system file manager; false when it is not one. */
  revealRunFile?(path: string): Promise<boolean>;
  updateState?(): Promise<UpdateInfo>;
  checkForUpdate?(): Promise<UpdateState>;
  downloadUpdate?(): Promise<UpdateState>;
  installUpdate?(): Promise<void>;
  setAutoUpdate?(on: boolean): Promise<boolean>;
  onUpdate?(listener: (state: UpdateState) => void): () => void;
  onUpdateHost?(listener: (host: PendingHost | null) => void): () => void;
}

/** Where an in-app update stands (apps/desktop/src/main/updates.ts). */
export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "latest"; checkedAt: string }
  | { kind: "available"; version: string }
  | { kind: "downloading"; version: string; percent: number }
  | { kind: "ready"; version: string; notes: string; installsOnQuit?: boolean }
  | { kind: "error"; message: string }
  | { kind: "blocked"; reason: "applications" }
  | { kind: "unavailable"; reason: string };

/** The background service still runs an older version until its running tasks finish. */
export interface PendingHost {
  version: string;
  liveRuns: number;
}

interface UpdateInfo {
  version: string;
  state: UpdateState;
  auto: boolean;
  host?: PendingHost | null;
}

/** The app's version and update state, live; null outside the desktop app. */
export function useAppUpdate() {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  useEffect(() => {
    const bridge = desktopBridge();
    if (!bridge?.updateState) return;
    let live = true;
    void (async () => {
      const next = await bridge.updateState!();
      if (live) setInfo(next);
    })();
    const off = bridge.onUpdate?.((state) =>
      setInfo((current) => current && { ...current, state }),
    );
    const offHost = bridge.onUpdateHost?.((host) =>
      setInfo((current) => current && { ...current, host }),
    );
    return () => {
      live = false;
      off?.();
      offHost?.();
    };
  }, []);
  const bridge = desktopBridge();
  return info && bridge
    ? {
        ...info,
        check: () => void bridge.checkForUpdate?.(),
        download: () => void bridge.downloadUpdate?.(),
        install: () => void bridge.installUpdate?.(),
        setAuto: (on: boolean) =>
          void (async () => {
            const auto = await bridge.setAutoUpdate?.(on);
            if (auto !== undefined) setInfo((c) => c && { ...c, auto });
          })(),
      }
    : null;
}

export function setDesktopWindowMode(mode: "onboarding" | "workbench"): void {
  const request = desktopBridge()?.setWindowMode?.(mode);
  if (request)
    void request.catch(() => {
      // The renderer can outlive the native window while the app is quitting.
    });
}

declare global {
  interface Window {
    alignDesktop?: DesktopBridge;
  }
}

export const desktopBridge = (): DesktopBridge | undefined =>
  typeof window === "undefined" ? undefined : window.alignDesktop;

/** `null` until the shell answers, and forever in a browser. */
export function useDesktopSettings(): {
  settings: DesktopSettings | null;
  saving: boolean;
  error: string | null;
  set(patch: Partial<DesktopSettings>): Promise<boolean>;
} {
  const bridge = desktopBridge();
  const [settings, setSettings] = useState<DesktopSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mutation = useRef(0);
  useEffect(() => {
    if (!bridge) return;
    let live = true;
    bridge
      .settings()
      .then((s) => live && setSettings(s))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [bridge]);
  const set = useCallback(
    async (patch: Partial<DesktopSettings>) => {
      if (!bridge) return false;
      const request = ++mutation.current;
      setSaving(true);
      setError(null);
      try {
        const confirmed = await bridge.setSettings(patch);
        if (request === mutation.current) {
          setSettings(confirmed);
          setSaving(false);
        }
        return true;
      } catch (cause) {
        if (request === mutation.current) {
          setSaving(false);
          setError(
            cause instanceof Error && cause.message.trim() ? cause.message : "unknown error",
          );
        }
        return false;
      }
    },
    [bridge],
  );
  return { settings, saving, error, set };
}
