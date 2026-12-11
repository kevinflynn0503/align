import { IconAlertTriangle } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { msg } from "../lib/i18n.js";
import { renderMermaid } from "../lib/mermaid-render.js";
import { useThemeMode } from "../lib/theme-mode.js";

/*
 * A ```mermaid fence drawn as a diagram. The drawing itself is shared with the
 * note editor (lib/mermaid-render). The theme follows the app's resolved
 * light/dark and re-renders on a flip.
 *
 * Nothing here is allowed to end as a blank box: a parse error shows the
 * message over the source, and an environment where the renderer produces no
 * SVG at all (happy-dom in tests, a headless build) falls back to the source.
 */

export interface MermaidProps {
  /** The diagram source, exactly as written inside the fence. */
  code: string;
}

type State =
  | { kind: "loading" }
  | { kind: "svg"; svg: string }
  | { kind: "error"; message: string }
  | { kind: "source" };

export function Mermaid({ code }: MermaidProps) {
  const { resolved } = useThemeMode();
  const [state, setState] = useState<State>({ kind: "loading" });
  // the last drawn height, so the skeleton on a re-render does not jump the page
  const [height, setHeight] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const drawn = box.current?.getBoundingClientRect().height;
    if (drawn) setHeight(drawn);
    if (!code.trim()) {
      setState({ kind: "source" });
      return;
    }
    let cancelled = false;
    setState({ kind: "loading" });
    renderMermaid(code, resolved === "dark")
      .then((svg) => {
        if (cancelled) return;
        setState(svg.includes("<svg") ? { kind: "svg", svg } : { kind: "source" });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        setState({ kind: "error", message });
      });
    return () => {
      cancelled = true;
    };
  }, [code, resolved]);

  if (state.kind === "loading")
    return (
      <div
        role="status"
        aria-label={msg("正在绘制图表…")}
        className="mx-3 my-3 animate-pulse rounded-lg bg-block"
        style={{ height: height ?? 96 }}
      />
    );

  if (state.kind === "svg")
    return (
      <div
        ref={box}
        className="flex justify-center overflow-x-auto px-3 py-3 [&_svg]:h-auto [&_svg]:max-w-full"
        // sanitised by mermaid itself under securityLevel "strict"
        dangerouslySetInnerHTML={{ __html: state.svg }}
      />
    );

  return (
    <div ref={box}>
      {state.kind === "error" && (
        <div className="mx-3 mt-3 flex items-start gap-2 rounded-lg bg-tint-red px-3 py-2 text-[12px] leading-[1.55]">
          <IconAlertTriangle size={14} className="mt-0.5 shrink-0 text-red" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-red">{msg("图表语法有误，下面是原文")}</p>
            <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[11.5px] text-text-2">
              {state.message}
            </pre>
          </div>
        </div>
      )}
      <pre className="overflow-x-auto px-3 py-2.5 font-mono text-[12px] leading-[1.65] text-text-1">
        <code>{code}</code>
      </pre>
    </div>
  );
}
