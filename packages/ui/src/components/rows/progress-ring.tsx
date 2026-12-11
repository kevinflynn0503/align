import { msg } from "../../lib/i18n.js";
import { cn } from "../../lib/cn.js";

/**
 * How much of a set of children is done, as a ring plus "2/5". The ring is the
 * glance, the numbers are the fact; there is never a percentage.
 */
export function ProgressRing({
  done,
  total,
  size = 12,
  className,
}: {
  done: number;
  total: number;
  size?: number;
  className?: string;
}) {
  const stroke = 2;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-block px-1.5 text-[11px] font-medium tabular-nums text-text-2",
        className,
      )}
      title={msg("{0} 项中完成 {1} 项", total, done)}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--line-2)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={ratio >= 1 ? "var(--green)" : "var(--purple)"}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      {done}/{total}
    </span>
  );
}
