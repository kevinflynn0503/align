import { Popover } from "@mantine/core";
import { IconCheck, IconChevronDown, IconSearch } from "@tabler/icons-react";
import { useMemo, useState, type ReactNode } from "react";

import { CliMark } from "../brand.js";
import type { Runtime } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { effortsForModel, modelCatalogForRuntime } from "../../screens/agents/model-options.js";
import { frontDeskDefaults } from "../../store.js";

/*
 * One compact picker for "which CLI, which model, how hard it thinks": the trigger reads as the
 * current choice; the popover has a rail of CLIs, a searchable model list (newest first, as the
 * catalog orders it) and the reasoning-effort levels of the chosen model. Used wherever the
 * guide asks for an agent's setup, so there is one way to say it.
 */

export interface AgentModelValue {
  runtime: string;
  model: string;
  effort: string;
}

/** Reasoning effort as people say it; unknown levels keep the CLI's own word. */
export function effortLabel(effort: string): string {
  const words: Record<string, string> = {
    minimal: msg("极低"),
    low: msg("低"),
    medium: msg("中"),
    high: msg("高"),
    xhigh: msg("很高"),
    max: msg("最高"),
  };
  return words[effort] ?? effort;
}

const modelName = (runtime: Runtime | undefined, id: string) =>
  modelCatalogForRuntime(runtime).find((entry) => entry.id === id)?.label || id;

const ROW =
  "flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-[12.5px] text-text-1 transition-colors hover:bg-hover";

function Tick({ on }: { on: boolean }) {
  return (
    <span className="grid size-4 shrink-0 place-items-center text-purple">
      {on && <IconCheck size={13} stroke={2.25} />}
    </span>
  );
}

export function AgentModelPicker({
  value,
  onChange,
  runtimes,
  renderUnavailable,
  label = msg("选择 Agent 和模型"),
  className,
}: {
  value: AgentModelValue;
  onChange: (next: AgentModelValue) => void;
  /** Every CLI worth showing; those not ready are dimmed and cannot be chosen. */
  runtimes: readonly Runtime[];
  /** What the middle column shows for a CLI that is not ready (its sign-in command, a re-check). */
  renderUnavailable?: ((runtime: Runtime) => ReactNode) | undefined;
  label?: string;
  className?: string | undefined;
}) {
  const [opened, setOpened] = useState(false);
  const [query, setQuery] = useState("");
  // The CLI being looked at in the popover; a dimmed one can be looked at but not chosen.
  const [viewing, setViewing] = useState<string | null>(null);
  const current = runtimes.find((entry) => entry.id === value.runtime);
  const shown = runtimes.find((entry) => entry.id === (viewing ?? value.runtime)) ?? current;
  const ready = (entry: Runtime) => entry.status === "ready";
  const needle = query.trim().toLowerCase();

  const rows = useMemo(() => {
    const from = needle ? runtimes.filter(ready) : shown && ready(shown) ? [shown] : [];
    return from.flatMap((entry) =>
      modelCatalogForRuntime(entry)
        .filter(
          (model) =>
            !needle ||
            entry.name.toLowerCase().includes(needle) ||
            model.id.toLowerCase().includes(needle) ||
            (model.label ?? "").toLowerCase().includes(needle),
        )
        .map((model) => ({ runtime: entry, model })),
    );
  }, [needle, runtimes, shown]);

  const picked = shown && ready(shown) ? shown : current;
  const levels = picked && picked.id === value.runtime ? effortsForModel(picked, value.model) : [];
  const summary = [
    modelName(current, value.model) || current?.name,
    value.effort && effortLabel(value.effort),
  ]
    .filter(Boolean)
    .join(" · ");

  const close = () => {
    setOpened(false);
    setQuery("");
    setViewing(null);
  };

  return (
    <Popover
      opened={opened}
      onChange={(next) => (next ? setOpened(true) : close())}
      position="bottom-start"
      width={520}
      withinPortal
      hideDetached={false}
      trapFocus
      classNames={{ dropdown: "overflow-hidden rounded-xl border border-line-2 bg-panel p-0" }}
    >
      <Popover.Target>
        <button
          type="button"
          aria-label={label}
          aria-haspopup="dialog"
          aria-expanded={opened}
          onClick={() => (opened ? close() : setOpened(true))}
          className={cn(
            "inline-flex h-9 min-w-0 max-w-full cursor-pointer items-center gap-2 rounded-lg bg-block px-2.5 text-[13px] text-text-1 transition-colors hover:bg-hover",
            opened && "bg-hover",
            className,
          )}
        >
          {current && <CliMark runtime={current.id} size={16} />}
          <span className="min-w-0 truncate">{summary}</span>
          <IconChevronDown size={13} className="shrink-0 text-text-3" />
        </button>
      </Popover.Target>
      <Popover.Dropdown>
        <div className="flex h-[300px] min-w-0">
          <div
            role="radiogroup"
            aria-label="CLI"
            className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-line-1 py-2"
          >
            {runtimes.map((entry) => {
              const usable = ready(entry);
              const on = entry.id === shown?.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={entry.name}
                  title={usable ? entry.name : `${entry.name} · ${msg("暂不可用")}`}
                  onClick={() => {
                    setViewing(entry.id);
                    if (usable && entry.id !== value.runtime) onChange(frontDeskDefaults(entry));
                  }}
                  className={cn(
                    "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg transition-colors hover:bg-hover",
                    on && "bg-block",
                    !usable && "opacity-45",
                  )}
                >
                  <CliMark runtime={entry.id} size={16} />
                </button>
              );
            })}
          </div>
          <div className="flex min-w-0 flex-1 flex-col border-r border-line-1">
            <label className="flex h-9 shrink-0 items-center gap-2 border-b border-line-1 px-3">
              <IconSearch size={13} className="shrink-0 text-text-3" />
              <input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.currentTarget.value)}
                placeholder={msg("搜索 Agent 和模型")}
                aria-label={msg("搜索 Agent 和模型")}
                className="min-w-0 flex-1 bg-transparent text-[12.5px] text-text-1 outline-none placeholder:text-text-4"
              />
            </label>
            <div className="min-h-0 flex-1 overflow-y-auto p-1">
              {shown && !ready(shown) && !needle ? (
                <div className="flex flex-col gap-2 px-2 py-2">
                  <span className="text-[12.5px] text-text-2">{shown.name}</span>
                  <span className="text-[12px] text-text-3">{msg("需要先安装或登录这个 CLI")}</span>
                  {renderUnavailable?.(shown)}
                </div>
              ) : rows.length === 0 ? (
                <p className="px-2 py-3 text-[12.5px] text-text-3">{msg("没有匹配项")}</p>
              ) : (
                <div role="radiogroup" aria-label={msg("模型")} className="flex flex-col">
                  {rows.map(({ runtime, model }) => {
                    const on = runtime.id === value.runtime && model.id === value.model;
                    return (
                      <button
                        key={`${runtime.id}:${model.id}`}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => {
                          const same = runtime.id === value.runtime;
                          const next = frontDeskDefaults(runtime, model.id);
                          const kept =
                            same && effortsForModel(runtime, model.id).includes(value.effort);
                          onChange(kept ? { ...next, effort: value.effort } : next);
                          setViewing(runtime.id);
                        }}
                        className={ROW}
                      >
                        <Tick on={on} />
                        {needle && <CliMark runtime={runtime.id} size={13} />}
                        <span className="min-w-0 flex-1 truncate">{model.label || model.id}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <div className="flex w-[148px] shrink-0 flex-col">
            <span className="flex h-9 shrink-0 items-center border-b border-line-1 px-3 text-[11.5px] text-text-3">
              {msg("推理强度")}
            </span>
            <div role="radiogroup" aria-label={msg("推理强度")} className="p-1">
              {levels.length > 0 && (
                <>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={value.effort === ""}
                    onClick={() => onChange({ ...value, effort: "" })}
                    className={ROW}
                  >
                    <Tick on={value.effort === ""} />
                    <span className="min-w-0 flex-1 truncate">{msg("默认")}</span>
                  </button>
                  {levels.map((level) => (
                    <button
                      key={level}
                      type="button"
                      role="radio"
                      aria-checked={value.effort === level}
                      onClick={() => onChange({ ...value, effort: level })}
                      className={ROW}
                    >
                      <Tick on={value.effort === level} />
                      <span className="min-w-0 flex-1 truncate">{effortLabel(level)}</span>
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}
