import { IconArrowRight, IconChevronDown, IconChevronUp } from "@tabler/icons-react";
import { useState } from "react";

import { CliMark } from "../../components/brand.js";
import { Button } from "../../components/primitives.js";
import {
  productCliGroups,
  type ProductCliGroup,
  RuntimeStatusWord,
} from "../../components/runtime-lines.js";
import type { Runtime } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";

const FIRST = ["codex", "claude", "dsh", "antigravity", "opencode", "cursor", "copilot"];

export type CliFamily = ProductCliGroup;

/** A CLI appears once. Its native/ACP/one-shot protocols belong to its options. */
export function cliFamilies(runtimes: readonly Runtime[]): CliFamily[] {
  return productCliGroups(runtimes).sort((a, b) => {
    const rank = (key: string) => (FIRST.includes(key) ? FIRST.indexOf(key) : FIRST.length);
    return rank(a.key) - rank(b.key) || a.name.localeCompare(b.name);
  });
}

export function CliPicker({
  families,
  selected,
  onPick,
}: {
  families: CliFamily[];
  selected: string;
  onPick: (runtime: Runtime) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? families : families.slice(0, 6);
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="min-w-0 truncate text-[17px] font-semibold">{msg("选择你使用的 CLI")}</h3>
        <p className="mt-1 text-[12.5px] leading-relaxed text-text-3">
          {msg("沿用你在这台电脑上的安装和登录。")}
        </p>
      </div>
      <div
        aria-label={msg("选择 CLI")}
        className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2.5"
      >
        {shown.map((family) => {
          const picked = family.runtimes.some((r) => r.id === selected);
          return (
            <button
              key={family.key}
              type="button"
              aria-label={msg("选择 {0}", family.name)}
              aria-pressed={picked}
              onClick={() => onPick(family.primary)}
              className={cn(
                "group flex min-w-0 flex-col gap-4 rounded-xl border border-line-1 p-4 text-left transition-colors hover:bg-hover",
                picked ? "bg-tint-purple" : "bg-panel",
              )}
            >
              <div className="flex min-w-0 items-center justify-between gap-3">
                <CliMark runtime={family.primary.id} size={30} />
                <IconArrowRight
                  size={15}
                  className="shrink-0 text-text-4 group-hover:text-text-2"
                />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="min-w-0 truncate text-[13px] font-medium">{family.name}</span>
                <RuntimeStatusWord status={family.primary.status} />
              </div>
            </button>
          );
        })}
      </div>
      {families.length === 0 && (
        <p role="status" className="rounded-xl bg-block p-4 text-[12.5px] text-text-3">
          {msg("正在读取可用的 CLI…")}
        </p>
      )}
      {families.length > 6 && (
        <Button
          variant="ghost"
          className="self-start"
          leftSection={all ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          onClick={() => setAll(!all)}
        >
          {all ? msg("收起") : msg("更多 CLI（{0}）", families.length - 6)}
        </Button>
      )}
    </div>
  );
}
