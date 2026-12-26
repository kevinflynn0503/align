import { useMemo, useSyncExternalStore } from "react";

import { EN } from "./i18n.en.js";

/*
 * Two languages, Chinese as the message id.
 *
 * The product is written in Chinese, so the Chinese sentence *is* the key:
 * `t("新任务")` returns "New task" under English and the key itself under
 * Chinese. That keeps the source readable (you see the real copy in the JSX),
 * makes a missing translation degrade to Chinese instead of to `screen.title`,
 * and lets `pnpm test` assert that every key in the dictionary still exists in
 * the source.
 *
 * Interpolation is positional: `t("{0} 正在执行另一个任务", agent.name)`.
 *
 * Like the theme, the choice lives in a module-level store so `<html lang>` is
 * right before the first paint and every caller sees one value.
 */

export type Lang = "zh" | "en";

const KEY = "align.lang";

/** The person's choice, else the system's first language; nothing is written until they choose. */
function stored(): Lang {
  try {
    const chosen = globalThis.localStorage?.getItem(KEY);
    if (chosen === "en" || chosen === "zh") return chosen;
  } catch {
    // no storage: fall through to the system language
  }
  const nav = globalThis.navigator;
  const system = nav?.languages?.[0] ?? nav?.language ?? "";
  return /^zh\b/i.test(system) ? "zh" : "en";
}

let lang: Lang = stored();
const listeners = new Set<() => void>();

function paint(): void {
  const root = globalThis.document?.documentElement;
  if (root) root.lang = lang === "en" ? "en" : "zh-Hans";
}

export function setLang(next: Lang): void {
  try {
    globalThis.localStorage?.setItem(KEY, next);
  } catch {
    // a sandbox without storage: the choice lasts this session
  }
  if (next === lang) {
    paint();
    return;
  }
  lang = next;
  paint();
  for (const listener of listeners) listener();
}

export function currentLang(): Lang {
  return lang;
}

/**
 * Translate. The key is the Chinese copy; `vars` fill `{0}`, `{1}`, …
 * Named `msg`, not `t`: `t` is already the local name for a Task all over the
 * screens, and shadowing it silently turns copy into a call on a task.
 */
export function msg(zh: string, ...vars: (string | number)[]): string {
  const s = lang === "en" ? (EN[zh] ?? zh) : zh;
  return vars.length ? s.replace(/\{(\d+)\}/g, (m, i) => String(vars[Number(i)] ?? m)) : s;
}

if (typeof document !== "undefined") paint();

/** Subscribing hook: components re-render when the language changes. */
export function useLang(): { lang: Lang; setLang(l: Lang): void; msg: typeof msg } {
  const value = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => lang,
    () => lang,
  );
  return useMemo(() => ({ lang: value, setLang, msg }), [value]);
}
