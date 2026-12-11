import type { ReactNode } from "react";

import { msg } from "../lib/i18n.js";

import { Rise } from "./transitions.js";

/**
 * Bottom padding the scrolling content under a floating composer keeps, so the
 * last row can always be scrolled clear of the bar.
 */
export const FLOATING_COMPOSER_PAD = "pb-24";

/**
 * Where a page's conversation entry sits: a layer centred over the bottom of
 * the page content, 16px up, content scrolling underneath it. The wrapper is transparent to
 * the pointer so the content behind it keeps scrolling; only the composer
 * itself takes clicks. Put it inside a `relative` content area.
 */
export function FloatingComposer({ children }: { children: ReactNode }) {
  return (
    // A layer over the page: no band behind it, nothing reserved; the page keeps its full height.
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex justify-center px-6 pb-4">
      <Rise
        role="region"
        aria-label={msg("对话入口")}
        className="pointer-events-auto min-w-0 w-full max-w-[720px]"
      >
        {children}
      </Rise>
    </div>
  );
}
