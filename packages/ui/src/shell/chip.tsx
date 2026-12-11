import type { ComponentProps } from "react";

import { cn } from "../lib/cn.js";

/*
 * Local stand-in for the shared `Chip` primitive of 32 §12.3 while the
 * primitives layer converges. V6: a chip never wraps and never shrinks; its
 * text truncates instead.
 */
export function Chip({ className, children, ...props }: Omit<ComponentProps<"button">, "type">) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[12px] text-text-2 hover:bg-hover hover:text-text-1",
        className,
      )}
    >
      {children}
    </button>
  );
}
