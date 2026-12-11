import { useReducedMotion, type Transition, type Variants } from "motion/react";

/*
 * The app's motion vocabulary. Everything that moves takes its time, curve and
 * distance from here, so a menu, a modal and a page change feel like one hand.
 * Motion is quiet: opacity plus a few pixels, never a bounce, never a loop.
 * Under prefers-reduced-motion every helper resolves to "no animation".
 */

/** Seconds, as motion/react wants them. */
export const duration = { fast: 0.14, base: 0.22, slow: 0.32 } as const;
/** The same, in milliseconds, for Mantine's transition props. */
export const durationMs = { fast: 140, base: 220, slow: 320 } as const;

export const ease = {
  /** Things arriving: quick start, long settle. */
  standard: [0.2, 0.7, 0.2, 1],
  /** Things leaving: slow start, gone quickly. */
  exit: [0.4, 0, 1, 1],
} as const satisfies Record<string, readonly number[]>;
/** CSS spelling of the same curves, for Mantine transitions and stylesheets. */
export const easeCss = {
  standard: "cubic-bezier(0.2, 0.7, 0.2, 1)",
  exit: "cubic-bezier(0.4, 0, 1, 1)",
} as const;

/** Pixels an element travels while it fades. */
export const distance = { page: 4, rise: 6, list: 4, popover: 4 } as const;
/** Scale a popover or modal starts from. */
export const scaleFrom = 0.98;

export const enterTransition: Transition = { duration: duration.base, ease: ease.standard };
export const exitTransition: Transition = { duration: duration.fast, ease: ease.exit };

/** Instant: what every variant becomes under reduced motion. */
export const instant: Transition = { duration: 0 };

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: enterTransition },
  exit: { opacity: 0, transition: exitTransition },
};

/** Fade plus a short rise: messages, cards, composers. */
export const rise: Variants = {
  hidden: { opacity: 0, y: distance.rise },
  visible: { opacity: 1, y: 0, transition: enterTransition },
  exit: { opacity: 0, y: 0, transition: exitTransition },
};

/** Popovers and modals: 0.98 → 1 with the fade. */
export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: scaleFrom },
  visible: { opacity: 1, scale: 1, transition: enterTransition },
  exit: { opacity: 0, scale: scaleFrom, transition: exitTransition },
};

/** Rows enter one after another, but the wait never grows past this many steps. */
export const LIST_STAGGER = 0.02;
export const LIST_STAGGER_CAP = 8;
/** Delay of the nth item in a list (seconds); a late addition (no index) has none. */
export function listDelay(index: number | undefined): number {
  return index === undefined ? 0 : Math.min(Math.max(index, 0), LIST_STAGGER_CAP) * LIST_STAGGER;
}

/** `custom` is the item's index. */
export const listItem: Variants = {
  hidden: { opacity: 0, y: distance.list },
  visible: (index?: number) => ({
    opacity: 1,
    y: 0,
    transition: { ...enterTransition, delay: listDelay(index) },
  }),
  exit: { opacity: 0, transition: exitTransition },
};

/** Props for one routed page: cross-fade plus a 4px slide. */
export function usePageTransition(routeKey: string) {
  const reduced = useReducedMotion();
  if (reduced) return { key: routeKey, initial: false } as const;
  return {
    key: routeKey,
    initial: { opacity: 0, y: distance.page },
    animate: { opacity: 1, y: 0, transition: enterTransition },
  } as const;
}

/** True when the person asked the system for less motion. */
export function useQuiet(): boolean {
  return useReducedMotion() === true;
}
