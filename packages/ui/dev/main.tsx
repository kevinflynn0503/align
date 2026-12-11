import { MockHost } from "@align/mock";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Workbench } from "../src/index.js";
import { DevPreviewBanner } from "../src/components/dev-preview-banner.js";
import "../src/styles.css";
import { createHttpHost } from "./http-host.js";

if (!import.meta.env.DEV) throw new Error("The browser Host entry is development-only");

const params = new URLSearchParams(location.search);
// Use the capability-bearing launch URL printed by browser-host.mjs to talk to a real Host.
// `?host=http://127.0.0.1:5181#hostToken=...` connects to
// `apps/desktop/scripts/browser-host.mjs`; otherwise the mock, where `?stress`
// swaps the tidy demo for the oversized fixtures the layout is audited against.
const bridge = params.get("host");
const readHashToken = () => new URLSearchParams(location.hash.slice(1)).get("hostToken") ?? "";
const initialToken = readHashToken();
if (bridge) {
  window.addEventListener("hashchange", () => {
    const nextToken = readHashToken();
    if (nextToken && nextToken !== initialToken) location.reload();
  });
}
const host = bridge
  ? createHttpHost(bridge, () => readHashToken() || initialToken)
  : new MockHost({
      seeded: params.get("empty") === null,
      stress: params.get("stress") !== null,
      tickMs: Number(params.get("tick") ?? 900),
      // ?locale=en seeds the demo project in English (README screenshots, English demo)
      ...(params.get("locale") === "en" ? { locale: "en" as const } : {}),
    });

// Handy for poking at the host from the console.
Object.assign(window, { host });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="flex h-full min-h-0 flex-col">
      <DevPreviewBanner live={Boolean(bridge)} />
      <div className="min-h-0 flex-1">
        <Workbench host={host} />
      </div>
    </div>
  </StrictMode>,
);
