// Secondary navigation composition from Multica 00e24a8 agent-overview-pane.tsx.
import type { ReactNode } from "react";
import { cn } from "../../lib/cn.js";

export function AgentSectionLayout<T extends string>({
  label,
  value,
  onChange,
  items,
  children,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  items: readonly { value: T; label: string }[];
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-full min-w-0 flex-col md:flex-row">
      <nav
        aria-label={label}
        className="shrink-0 border-b border-line-1 px-4 py-4 md:w-[184px] md:border-b-0 md:border-r"
      >
        <div className="flex min-w-0 gap-1 overflow-x-auto md:flex-col">
          {items.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-current={value === item.value ? "page" : undefined}
              onClick={() => onChange(item.value)}
              className={cn(
                "flex h-(--row) min-w-0 shrink-0 items-center rounded-md px-3 text-left text-[13px] transition-colors",
                value === item.value
                  ? "bg-selected font-medium text-text-1"
                  : "text-text-3 hover:bg-hover hover:text-text-1",
              )}
            >
              <span className="min-w-0 truncate">{item.label}</span>
            </button>
          ))}
        </div>
      </nav>
      <div className="min-w-0 flex-1 px-6 py-6 md:px-8">
        <div className="max-w-[840px] min-w-0">{children}</div>
      </div>
    </div>
  );
}
