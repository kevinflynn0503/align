/*
 * The one place that draws Mermaid: the read-only Markdown (chat, previews)
 * and the note editor's code block both call `renderMermaid`, so a diagram
 * cannot be drawn differently depending on where it appears. The library is
 * 2 MB, so it is imported on the first diagram and never before; the promise
 * is shared so ten diagrams on one page fetch it once.
 */

type MermaidApi = typeof import("mermaid").default;

let loader: Promise<MermaidApi> | null = null;
function loadMermaid(): Promise<MermaidApi> {
  loader ??= import("mermaid").then((m) => m.default);
  return loader;
}

// mermaid rejects React's ":r1:" ids, and every call needs a fresh one
let sequence = 0;

/** The SVG text for a diagram, or a rejection carrying mermaid's parse error. */
export async function renderMermaid(code: string, dark: boolean): Promise<string> {
  const mermaid = await loadMermaid();
  mermaid.initialize({
    startOnLoad: false,
    theme: dark ? "dark" : "neutral",
    securityLevel: "strict",
    fontFamily: "var(--font-sans)",
    suppressErrorRendering: true,
  });
  const { svg } = await mermaid.render(`mermaid-${++sequence}`, code);
  return svg;
}

export function isMermaidLanguage(language: string): boolean {
  return language.trim().toLowerCase() === "mermaid";
}
