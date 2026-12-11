import { Popover } from "@mantine/core";
import { IconCalendar, IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { useState } from "react";

import { cn } from "../../lib/cn.js";
import { msg, useLang } from "../../lib/i18n.js";
import { Button, IconButton } from "../primitives.js";

const dateText = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

/** A date is picked in place, using the same unframed property trigger as other fields. */
export function DatePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { lang } = useLang();
  const locale = lang === "zh" ? "zh-CN" : "en";
  const [open, setOpen] = useState(false);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date();
  const selected = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const [month, setMonth] = useState(
    () => new Date(selected.getFullYear(), selected.getMonth(), 1),
  );
  const start = new Date(month.getFullYear(), month.getMonth(), 1 - month.getDay());
  const days = Array.from(
    { length: 42 },
    (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i),
  );
  const select = (next: string) => {
    onChange(next);
    setOpen(false);
  };
  return (
    <Popover
      opened={open}
      onChange={setOpen}
      position="bottom-start"
      width={264}
      withinPortal
      trapFocus
    >
      <Popover.Target>
        <button
          type="button"
          aria-label={`${label}：${value || msg("未设置")}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
            setOpen(!open);
          }}
          className="-mx-1.5 inline-flex h-(--row) min-w-0 max-w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-hover"
        >
          <IconCalendar size={14} className="shrink-0 text-text-3" />
          <span className={cn("min-w-0 truncate", !value && "text-text-3")}>
            {value || msg("未设置")}
          </span>
        </button>
      </Popover.Target>
      <Popover.Dropdown role="dialog" aria-label={label}>
        <div className="flex h-(--row) items-center gap-1">
          <IconButton
            label={msg("上个月")}
            onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}
          >
            <IconChevronLeft size={14} />
          </IconButton>
          <span className="min-w-0 flex-1 truncate text-center text-[12px]">
            {month.toLocaleDateString(locale, { year: "numeric", month: "long" })}
          </span>
          <IconButton
            label={msg("下个月")}
            onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}
          >
            <IconChevronRight size={14} />
          </IconButton>
        </div>
        <div className="grid grid-cols-7 gap-0.5" role="group" aria-label={msg("选择日期")}>
          {days.slice(0, 7).map((day) => (
            <span
              key={dateText(day)}
              className="flex h-(--row) min-w-0 items-center justify-center truncate text-[11px] text-text-3"
            >
              {day.toLocaleDateString(locale, { weekday: "short" })}
            </span>
          ))}
          {days.map((day) => (
            <button
              key={dateText(day)}
              type="button"
              aria-label={dateText(day)}
              aria-pressed={value === dateText(day)}
              onClick={() => select(dateText(day))}
              onKeyDown={(event) => {
                const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[
                  event.key
                ];
                if (!offset) return;
                event.preventDefault();
                const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);
                const target = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(
                  `[aria-label="${dateText(next)}"]`,
                );
                target?.focus();
              }}
              className={cn(
                "h-(--row) min-w-0 truncate rounded-md text-[12px] hover:bg-hover",
                value === dateText(day)
                  ? "bg-purple-bg text-purple"
                  : day.getMonth() === month.getMonth()
                    ? "text-text-1"
                    : "text-text-4",
              )}
            >
              {day.getDate()}
            </button>
          ))}
        </div>
        <div className="mt-2 flex justify-between">
          <Button size="xs" variant="ghost" onClick={() => select(dateText(new Date()))}>
            {msg("今天")}
          </Button>
          <Button size="xs" variant="ghost" onClick={() => select("")}>
            {msg("清除")}
          </Button>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}
