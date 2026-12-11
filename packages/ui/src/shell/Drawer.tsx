import { FocusTrap } from "@mantine/core";
import { useFocusReturn } from "@mantine/hooks";
import { motion } from "motion/react";
import type { ReactNode } from "react";

import { fadeIn, scaleIn, useQuiet } from "../lib/motion.js";

import { useStore } from "../store.js";

/*
 * The detail frame (interaction §4): every piece of work opens centred over
 * the screen — one 1px border, no shadow, no blur, a light scrim behind it.
 * Esc or a click outside closes it. The file keeps its name because the
 * panels underneath still say "drawer" in their paths; only the frame moved.
 */

export function Drawer({
  label,
  children,
  inline = false,
}: {
  /** Accessible name of the panel; it says what is in it. */
  label: string;
  inline?: boolean;
  children: ReactNode;
}) {
  const s = useStore();
  useFocusReturn({ opened: !inline });
  const quiet = useQuiet();
  const still = quiet ? { initial: false } : { initial: "hidden", animate: "visible" };
  if (inline)
    return (
      <aside aria-label={label} className="flex h-full min-h-0 flex-col overflow-hidden bg-panel">
        {children}
      </aside>
    );
  return (
    <motion.div
      {...still}
      variants={fadeIn}
      className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-6"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) s.close();
      }}
    >
      <FocusTrap active>
        <motion.aside
          {...still}
          variants={scaleIn}
          aria-label={label}
          className="flex h-[min(92vh,980px)] w-[min(1080px,100%)] flex-col overflow-hidden rounded-2xl border border-line-2 bg-panel"
        >
          {children}
        </motion.aside>
      </FocusTrap>
    </motion.div>
  );
}
