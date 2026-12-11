import { IconFlask } from "@tabler/icons-react";
import { useLang } from "../lib/i18n.js";

/** The mock development entry must not be mistaken for a live project. */
export function DevPreviewBanner({ live = false }: { live?: boolean }) {
  const { msg } = useLang();
  return (
    <div
      role="status"
      className="flex h-(--row) shrink-0 items-center justify-center gap-2 bg-tint-amber px-3 text-[11px] text-amber"
    >
      <IconFlask size={14} className="shrink-0" />
      <span className="min-w-0 truncate">
        {live ? msg("开发桥 · 真实项目，仅用于本地调试") : msg("演示项目 · 内容和执行均为模拟")}
      </span>
    </div>
  );
}
