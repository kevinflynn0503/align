import { Textarea } from "@mantine/core";
import { useState } from "react";

import { Button, Text } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { type Store, useStore } from "../../store.js";

/*
 * 设置 › 运行时 › 环境变量 (32 §5.3): the variables one CLI is probed and
 * launched with — a guard wrapper's `CLAUDE_GUARD_ASSUME_YES=1`, a proxy.
 * Collapsed it is one row with a count; open it is a monospace textarea of
 * `KEY=VALUE` lines with 保存 / 清除, the way the binary field commits whole.
 */

type RuntimeRow = Store["runtimes"][number];

/** `KEY=VALUE` per line; blank lines and `#` comments are skipped, quotes around a value dropped. */
export function parseEnvLines(text: string): { [name: string]: string } {
  const out: { [name: string]: string } = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const name = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && /^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    if (name) out[name] = value;
  }
  return out;
}

export function formatEnvLines(env: Readonly<Record<string, string>> | undefined): string {
  return Object.entries(env ?? {})
    .map(([name, value]) => `${name}=${value}`)
    .join("\n");
}

export function RuntimeEnvEditor({ r }: { r: RuntimeRow }) {
  const s = useStore();
  const [draft, setDraft] = useState<string | null>(null);
  const count = Object.keys(r.env ?? {}).length;
  if (draft === null) {
    return (
      <div className="flex h-(--row) items-center gap-2">
        <Text tone={3} className="shrink-0 text-[11.5px]">
          {msg("环境变量")}
        </Text>
        <Text tone={count ? 2 : 4} mono className="text-[11.5px]" title={formatEnvLines(r.env)}>
          {count ? msg("{0} 个变量", count) : msg("未设置")}
        </Text>
        <span className="flex-1" />
        <Button variant="ghost" size="xs" onClick={() => setDraft(formatEnvLines(r.env))}>
          {msg("编辑环境变量")}
        </Button>
      </div>
    );
  }
  const save = () => {
    const parsed = parseEnvLines(draft);
    s.setRuntimeEnv(r.id, Object.keys(parsed).length ? parsed : null);
    setDraft(null);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <Textarea
        size="xs"
        autosize
        minRows={3}
        maxRows={8}
        autoFocus
        aria-label={msg("{0} 的环境变量", r.name)}
        placeholder={"CLAUDE_GUARD_ASSUME_YES=1\nHTTPS_PROXY=http://127.0.0.1:7890"}
        value={draft}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setDraft(null);
        }}
        styles={{ input: { fontFamily: "var(--font-mono)", fontSize: 11.5 } }}
      />
      <div className="flex h-(--row) items-center gap-2">
        <Text tone={4} className="text-[11px]">
          {msg("每行一个 KEY=VALUE；空行和 # 开头的行会被忽略")}
        </Text>
        <span className="flex-1" />
        <Button variant="ghost" size="xs" onClick={() => setDraft(null)}>
          {msg("取消")}
        </Button>
        {count > 0 && (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => {
              s.setRuntimeEnv(r.id, null);
              setDraft(null);
            }}
          >
            {msg("清除")}
          </Button>
        )}
        <Button variant="primary" size="xs" onClick={save}>
          {msg("保存")}
        </Button>
      </div>
    </div>
  );
}
