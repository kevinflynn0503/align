import { Workbench } from "@align/ui";
import "@align/ui/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { createIpcHost } from "./ipc-host.js";

const host = createIpcHost(window.alignHost);

/*
 * Theme handshake with main. The ui keeps the mode in localStorage and
 * announces changes on `align:theme-mode`; we pass those down as the
 * `nativeTheme` source, and pass whatever nativeTheme resolves to back up on
 * `align:system-theme`. The first exchange happens before render, so the
 * page never paints the wrong shell colour.
 */
type ThemeMode = "system" | "light" | "dark";

/** `null` when the user has never chosen; main's remembered source then wins. */
function storedMode(): ThemeMode | null {
  try {
    const v = localStorage.getItem("align.theme");
    return v === "light" || v === "dark" || v === "system" ? v : null;
  } catch {
    return null;
  }
}

const announce = (resolved: "light" | "dark") =>
  window.dispatchEvent(new CustomEvent("align:system-theme", { detail: resolved }));

async function start(): Promise<void> {
  const bridge = window.alignHost;
  try {
    const mode = storedMode();
    announce(mode ? await bridge.setThemeSource(mode) : await bridge.resolvedTheme());
    bridge.onThemeChange(announce);
    window.addEventListener("align:theme-mode", (e) => {
      void bridge.setThemeSource((e as CustomEvent<ThemeMode>).detail);
    });
  } catch {
    // no bridge, or one without the theme channel: the media query still answers
  }
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Workbench host={host} />
    </StrictMode>,
  );
}

void start();
