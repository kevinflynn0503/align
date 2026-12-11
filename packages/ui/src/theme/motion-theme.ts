import type { MantineTransition } from "@mantine/core";

/** What a Mantine floating or modal component takes as its transition props. */
interface TransitionProps {
  transition: MantineTransition;
  duration: number;
  exitDuration?: number;
  timingFunction?: string;
}

import { durationMs, easeCss, scaleFrom } from "../lib/motion.js";

/*
 * Mantine's own transitions (menus, popovers, modals, tooltips, select
 * dropdowns, toasts) spoken in lib/motion's tokens, declared once and handed
 * to the theme. Arriving takes `duration`; leaving takes the fast duration on
 * the exit curve. `respectReducedMotion` in theme.ts makes all of it instant.
 */

const from = `scale(${scaleFrom})`;

/** A floating panel: fades in while settling from 0.98 → 1 and a few pixels above. */
const popover: MantineTransition = {
  in: { opacity: 1, transform: "scale(1) translateY(0)" },
  out: { opacity: 0, transform: `${from} translateY(-4px)` },
  common: { transformOrigin: "top" },
  transitionProperty: "opacity, transform",
};

/** A modal: 0.98 → 1 in place, no travel. */
const scale: MantineTransition = {
  in: { opacity: 1, transform: "scale(1)" },
  out: { opacity: 0, transform: from },
  common: { transformOrigin: "center" },
  transitionProperty: "opacity, transform",
};

const timing = { timingFunction: easeCss.standard } as const;

export const popoverTransition: TransitionProps = {
  transition: popover,
  duration: durationMs.fast,
  exitDuration: durationMs.fast,
  ...timing,
};
export const comboboxTransition: TransitionProps = {
  transition: popover,
  duration: durationMs.fast,
  exitDuration: 100,
  ...timing,
};
export const modalTransition: TransitionProps = {
  transition: scale,
  duration: durationMs.base,
  exitDuration: durationMs.fast,
  ...timing,
};
export const tooltipTransition = {
  transition: "fade" as const,
  duration: durationMs.fast,
  exitDuration: 100,
  ...timing,
};
/** Mantine's Notifications takes one duration for both directions. */
export const notificationsMotion = { transitionDuration: durationMs.base };
