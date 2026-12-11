import { useMemo, useSyncExternalStore } from "react";

/*
 * The one place that decides light or dark. The choice is a module-level store
 * rather than React state so `data-theme` is on <html> before the first paint
 * and every caller — including the two roots in apps/desktop — sees one value.
 *
 * The desktop shell owns the native window appearance, so it speaks to us over
 * two window events instead of an import (the ui entry point exports
 * only `Workbench`):
 *   in   align:system-theme  detail "light" | "dark"  — nativeTheme said so
 *   out  align:theme-mode    detail ThemeMode         — the user chose this
 */

export type ThemeMode = "system" | "light" | "dark";
type Resolved = "light" | "dark";

const KEY = "align.theme";
const SYSTEM_EVENT = "align:system-theme";
const MODE_EVENT = "align:theme-mode";
const QUERY = "(prefers-color-scheme: dark)";

interface Snapshot {
  mode: ThemeMode;
  resolved: Resolved;
}

// happy-dom and the packaged renderer both reach here before their globals are
// complete, so every browser API below is optional.
function storedMode(): ThemeMode {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v === "light" || v === "dark" || v === "system" ? v : "system";
  } catch {
    return "system";
  }
}

function mediaQuery(): MediaQueryList | undefined {
  try {
    return globalThis.matchMedia?.(QUERY);
  } catch {
    return undefined;
  }
}

let mode = storedMode();
let systemDark = mediaQuery()?.matches ?? false;
let snapshot: Snapshot = {
  mode,
  resolved: mode === "system" ? (systemDark ? "dark" : "light") : mode,
};

const listeners = new Set<() => void>();

function publish(): void {
  const resolved = mode === "system" ? (systemDark ? "dark" : "light") : mode;
  if (snapshot.mode === mode && snapshot.resolved === resolved) return;
  snapshot = { mode, resolved };
  paint();
  for (const listener of listeners) listener();
}

function paint(): void {
  const root = globalThis.document?.documentElement;
  if (root) root.dataset["theme"] = snapshot.resolved;
}

function setMode(next: ThemeMode): void {
  if (next === mode) return;
  mode = next;
  try {
    globalThis.localStorage?.setItem(KEY, next);
  } catch {
    // private mode or a sandbox without storage: the choice lasts this session
  }
  globalThis.dispatchEvent?.(new CustomEvent(MODE_EVENT, { detail: next }));
  publish();
}

function listen(): void {
  const mq = mediaQuery();
  mq?.addEventListener?.("change", (e) => {
    systemDark = e.matches;
    publish();
  });
  globalThis.addEventListener?.(SYSTEM_EVENT, (e) => {
    systemDark = (e as CustomEvent<string>).detail === "dark";
    publish();
  });
}

if (typeof document !== "undefined") {
  paint();
  listen();
}

export function useThemeMode(): {
  mode: ThemeMode;
  resolved: Resolved;
  setMode(m: ThemeMode): void;
} {
  const state = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => snapshot,
    () => snapshot,
  );
  return useMemo(() => ({ mode: state.mode, resolved: state.resolved, setMode }), [state]);
}
