import { Modal } from "@mantine/core";

import { msg } from "../lib/i18n.js";
import { Kbd } from "./primitives.js";

/*
 * One table for every key the ui listens to. `app.tsx` reads `combo`
 * to decide what fired; the help panel reads `label` / `group` / `when` to
 * describe it.
 */

export type When = "always" | "list" | "panel";

export interface Shortcut {
  id: string;
  combo: string;
  alt?: string;
  label: string;
  group: string;
  when: When;
}

export const WHEN_LABEL: { [K in When]: string } = {
  always: "任何时候",
  list: "频道工作树",
  panel: "任务弹窗",
};

export const SHORTCUTS: Shortcut[] = [
  { id: "help", combo: "?", alt: "mod+/", label: "快捷键帮助", group: "全局", when: "always" },
  {
    id: "search",
    combo: "mod+k",
    alt: "/",
    label: "搜频道、任务、应用与文件",
    group: "全局",
    when: "always",
  },
  { id: "new-task", combo: "c", label: "新任务", group: "全局", when: "always" },
  { id: "close", combo: "escape", label: "关闭弹窗，或退出输入", group: "全局", when: "always" },
  { id: "sidebar", combo: "mod+\\", label: "折叠 / 展开侧栏", group: "全局", when: "always" },
  {
    id: "notifications",
    combo: "mod+shift+i",
    alt: "g i",
    label: "通知面板",
    group: "全局",
    when: "always",
  },
  {
    id: "back",
    combo: "mod+[",
    alt: "alt+arrowleft",
    label: "后退",
    group: "导航",
    when: "always",
  },
  {
    id: "forward",
    combo: "mod+]",
    alt: "alt+arrowright",
    label: "前进",
    group: "导航",
    when: "always",
  },
  { id: "go-project", combo: "g p", label: "项目全局", group: "跳转", when: "always" },
  { id: "go-chat", combo: "g c", label: "主协调官对话", group: "跳转", when: "always" },
  { id: "go-agents", combo: "g a", label: "Agents", group: "跳转", when: "always" },
  { id: "next", combo: "j", label: "选中下一个", group: "选择", when: "list" },
  { id: "prev", combo: "k", label: "选中上一个", group: "选择", when: "list" },
  { id: "open", combo: "enter", label: "打开选中的任务", group: "选择", when: "list" },
  { id: "dispatch", combo: "d", label: "派发选中的任务", group: "选择", when: "list" },
  { id: "dispatch-open", combo: "mod+enter", label: "派发当前任务", group: "弹窗", when: "panel" },
];

export const JUMPS: { [key: string]: string } = {
  p: "go-project",
  c: "go-chat",
  a: "go-agents",
  i: "notifications",
};

const IS_MAC =
  typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);

const CAP: { [key: string]: string } = {
  mod: IS_MAC ? "⌘" : "Ctrl",
  ctrl: "Ctrl",
  shift: "⇧",
  alt: IS_MAC ? "⌥" : "Alt",
  enter: "⏎",
  escape: "Esc",
  tab: "Tab",
  arrowleft: "←",
  arrowright: "→",
};

const CODE_KEY: { [code: string]: string } = {
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Slash: "/",
};

export function caps(combo: string): string[][] {
  return combo
    .split(" ")
    .map((step) => step.split("+").map((k) => CAP[k] ?? (k.length === 1 ? k.toUpperCase() : k)));
}

export function matches(e: KeyboardEvent, chord: string): boolean {
  const parts = chord.split("+");
  const key = parts.pop()!;
  if (parts.includes("ctrl")) {
    if (!e.ctrlKey || e.metaKey) return false;
  } else if (parts.includes("mod") !== (e.metaKey || e.ctrlKey)) return false;
  if (parts.includes("alt") !== e.altKey) return false;
  if (key !== "?" && parts.includes("shift") !== e.shiftKey) return false;
  return e.key.toLowerCase() === key || CODE_KEY[e.code] === key;
}

export function ShortcutsHelp({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const groups: string[] = [];
  for (const s of SHORTCUTS) if (!groups.includes(s.group)) groups.push(s.group);
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={msg("快捷键")}
      centered
      size={620}
      radius="lg"
      overlayProps={{ backgroundOpacity: 0.22 }}
      transitionProps={{ transition: "pop", duration: 170 }}
    >
      <div className="grid grid-cols-2 gap-x-8 gap-y-6 pb-1">
        {groups.map((g) => {
          const rows = SHORTCUTS.filter((s) => s.group === g);
          return (
            <section key={g}>
              <h3 className="mb-1 flex items-baseline gap-2 text-[12px] font-medium text-text-3">
                {msg(g)}
                <span className="text-[11px] text-text-4">{msg(WHEN_LABEL[rows[0]!.when])}</span>
              </h3>
              <ul>
                {rows.map((s) => (
                  <li key={s.id} className="flex h-8 items-center gap-2 text-[12.5px]">
                    <span className="min-w-0 flex-1 truncate">{msg(s.label)}</span>
                    <Keys combo={s.combo} />
                    {s.alt && (
                      <>
                        <span className="text-[11px] text-text-4">{msg("或")}</span>
                        <Keys combo={s.alt} />
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="border-t border-line-1 pt-3 text-[11.5px] text-text-3">
        {msg(
          "在输入框、文本域里打字时，除 Esc 和 {0} 外都不会触发。",
          caps("mod+enter")[0]!.join(""),
        )}
      </p>
    </Modal>
  );
}

function Keys({ combo }: { combo: string }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {caps(combo).map((step, i) => (
        <span key={i} className="inline-flex items-center gap-0.5">
          {step.map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
        </span>
      ))}
    </span>
  );
}
