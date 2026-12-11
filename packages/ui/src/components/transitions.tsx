import { AnimatePresence, motion, type Variants } from "motion/react";
import type { ReactNode } from "react";

import { cn } from "../lib/cn.js";
import {
  enterTransition,
  exitTransition,
  scaleIn,
  rise,
  fadeIn,
  listItem,
  usePageTransition,
  useQuiet,
} from "../lib/motion.js";

/*
 * Ready-made entrances on top of lib/motion. Each plays once, when the element
 * mounts; a re-render of the parent never replays it. Under reduced motion they
 * are plain elements.
 */

/**
 * Wraps the routed screen. A new `routeKey` fades the old page out (140ms),
 * then the new one in with a 4px slide. Same key, same page: nothing moves and
 * the content keeps its state.
 */
export function PageTransition({
  routeKey,
  children,
  className,
}: {
  routeKey: string;
  children: ReactNode;
  className?: string;
}) {
  // The new page arrives at once and eases in; the old one leaves without holding it up,
  // so a switch never waits on an exit (and nothing stale stays clickable).
  const { key, ...props } = usePageTransition(routeKey);
  return (
    <motion.div key={key} {...props} className={cn("h-full min-h-0 min-w-0", className)}>
      {children}
    </motion.div>
  );
}

function Entrance({
  variants,
  custom,
  className,
  children,
  ...rest
}: {
  variants: Variants;
  custom?: number | undefined;
  className?: string | undefined;
  children?: ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
  const quiet = useQuiet();
  if (quiet)
    return (
      <div className={className} {...rest}>
        {children}
      </div>
    );
  return (
    <motion.div
      className={className}
      variants={variants}
      custom={custom}
      initial="hidden"
      animate="visible"
      // motion's own props would clash with the DOM handlers of the same name
      {...(rest as object)}
    >
      {children}
    </motion.div>
  );
}

type EntranceProps = Omit<
  React.HTMLAttributes<HTMLDivElement>,
  "onDrag" | "onDragStart" | "onDragEnd" | "onAnimationStart"
> & { className?: string; children?: ReactNode };

export const FadeIn = (p: EntranceProps) => <Entrance variants={fadeIn} {...p} />;
export const Rise = (p: EntranceProps) => <Entrance variants={rise} {...p} />;
export const ScaleIn = (p: EntranceProps) => <Entrance variants={scaleIn} {...p} />;
/** Rows past this position in a list appear without an entrance of their own. */
export const LIST_ENTRANCE_CAP = 12;

/**
 * One row of a list; `index` staggers the first view (capped), omit it for a later addition.
 * `long` marks a row of a long list (dozens of rows): it is a plain element whose layout and
 * paint the browser skips while it is off screen, instead of one animated element per row.
 */
export const ListItem = ({
  index,
  long,
  className,
  ...p
}: EntranceProps & { index?: number | undefined; long?: boolean | undefined }) =>
  long || (index !== undefined && index >= LIST_ENTRANCE_CAP) ? (
    <div className={cn(long && "row-lazy", className)} {...p} />
  ) : (
    <Entrance variants={listItem} custom={index} className={className} {...p} />
  );

/**
 * A block that opens and closes by height (a tree's children, a project's channels): it grows
 * from and shrinks to nothing instead of appearing at once and pushing what is below.
 */
export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const quiet = useQuiet();
  if (quiet) return open ? <>{children}</> : null;
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1, transition: enterTransition }}
          exit={{ height: 0, opacity: 0, transition: exitTransition }}
          className="overflow-hidden"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
