import { isMermaidLanguage, renderMermaid } from "../../lib/mermaid-render.js";
import { msg } from "../../lib/i18n.js";

/*
 * A ```mermaid fence keeps its diagram inside the editor: the code block opens
 * on the picture (see `previewOnlyByDefault` in config.ts) and a toggle swaps
 * it for the source. The drawing is the one the read-only Markdown uses
 * (lib/mermaid-render). A diagram that does not parse is still a picture slot:
 * it shows the error and the source inline, so nothing is lost or blank.
 */

function failure(error: unknown, content: string): HTMLElement {
  const box = document.createElement("div");
  box.className = "md-diagram-error";
  box.setAttribute("role", "alert");
  const title = document.createElement("p");
  title.className = "md-diagram-error-title";
  title.textContent = msg("图表语法有误，下面是原文");
  const detail = document.createElement("pre");
  detail.textContent = error instanceof Error ? error.message : String(error);
  const source = document.createElement("pre");
  source.className = "md-diagram-error-source";
  source.textContent = content;
  box.append(title, detail, source);
  return box;
}

/** Crepe's `renderPreview`: `null` means "this fence has no picture". */
export function renderDiagram(
  language: string,
  content: string,
  apply: (value: null | string | HTMLElement) => void,
): null | undefined {
  if (!isMermaidLanguage(language) || !content.trim()) return null;
  const dark = globalThis.document?.documentElement.dataset.theme === "dark";
  void renderMermaid(content, dark)
    .then((svg) => {
      const box = document.createElement("div");
      box.className = "md-diagram";
      // sanitised by mermaid itself under securityLevel "strict"
      box.innerHTML = svg;
      apply(svg.includes("<svg") ? box : null);
    })
    .catch((error: unknown) => apply(failure(error, content)));
  return undefined;
}
