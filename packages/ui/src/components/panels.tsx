import { useCallback, useEffect, useRef, useState } from "react";
import { Separator, usePanelRef, type PanelSize } from "react-resizable-panels";

import { cn } from "../lib/cn.js";

/*
 * Side panels are react-resizable-panels. This is the thin glue every panel shares: the open
 * state stays with its owner (a keyboard shortcut, a button, the store), and the panel follows
 * it through the library's imperative collapse/expand. A drag that collapses the panel reports
 * back through `onOpenChange`.
 */

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** How long the group keeps its transition after a toggle; styles.css animates `flex-grow`. */
const ANIMATE_MS = 320;

export function useCollapsiblePanel(
  open: boolean,
  onOpenChange: (open: boolean) => void,
  /** Width in px a panel that was never open opens to (the library would use its minimum). */
  openSize: number,
) {
  const panelRef = usePanelRef();
  const wanted = useRef(open);
  wanted.current = open;
  const report = useRef(onOpenChange);
  report.current = onOpenChange;
  const settled = useRef(false);
  /** Whether the panel has had an open size of its own: from storage, a drag or an earlier open. */
  const sized = useRef(false);
  /** Until when a size report may still describe the layout from before our own collapse/expand. */
  const quietUntil = useRef(0);
  const [animating, setAnimating] = useState(false);

  const follow = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    quietUntil.current = Date.now() + ANIMATE_MS + 100;
    if (wanted.current && panel.isCollapsed()) {
      if (sized.current) panel.expand();
      else panel.resize(openSize);
      sized.current = true;
    } else if (!wanted.current && !panel.isCollapsed()) panel.collapse();
  }, [panelRef, openSize]);

  useEffect(() => {
    if (settled.current && !reducedMotion()) {
      setAnimating(true);
      const timer = setTimeout(() => setAnimating(false), ANIMATE_MS);
      follow();
      return () => clearTimeout(timer);
    }
    follow();
    return undefined;
  }, [open, follow]);

  const onResize = useCallback(
    (size: PanelSize) => {
      // The first report is the layout the panel mounted with: the owner's state wins over it.
      if (!settled.current) {
        settled.current = true;
        if (size.asPercentage > 0) sized.current = true;
        follow();
        return;
      }
      // While our own toggle settles, reports are measurements taken mid-transition.
      if (Date.now() < quietUntil.current) return;
      const isOpen = size.asPercentage > 0;
      if (isOpen !== wanted.current) report.current(isOpen);
    },
    [follow],
  );

  return { panelRef, onResize, animating };
}

/**
 * The handle between two panels. It takes no room of its own: a line shows on hover and while
 * dragging, on the boundary between its neighbours.
 */
export function PanelHandle({ className }: { className?: string }) {
  return (
    <Separator
      className={cn(
        "relative z-10 w-0 outline-none",
        "after:absolute after:inset-y-0 after:-left-px after:w-0.5 after:bg-transparent after:transition-colors",
        "data-[separator=hover]:after:bg-purple-border data-[separator=active]:after:bg-purple",
        className,
      )}
    />
  );
}
