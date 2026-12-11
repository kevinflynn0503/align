import { Tooltip } from "@mantine/core";
import { IconCopy } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { CliMark } from "./brand.js";

import { RUNTIME_STATUS, type Runtime } from "../data/model.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";
import { cliIdentity, type KnownCliKey } from "../lib/cli-identity.js";
import { useStore } from "../store.js";

/*
 * How a CLI of the catalog reads on the two screens a person meets before the
 * board: 欢迎 and the guided flow (32 §5.3, §12.1). One product mark, one status
 * word with its dot, the version, and — when the CLI is installed but logged
 * out — the one command that fixes it, ready to copy. No hover states: these
 * rows are something to read, not something to click.
 */

/**
 * The CLIs onboarding puts first, in this order. `oneshot:*` variants of the
 * same binaries are a per-Agent choice, not a way in, so they stay hidden;
 * anything else in the catalog follows the named ones.
 */
const FIRST_CLASS = [
  "claude",
  "codex",
  "dsh",
  "antigravity",
  "acp:opencode",
  "acp:cursor",
  "acp:copilot",
  "acp:kimi",
  "acp:hermes",
  "acp:kiro",
];

export interface ProductCliGroup {
  key: string;
  name: string;
  primary: Runtime;
  runtimes: Runtime[];
}

/** The transport stays an implementation detail beneath one product-level CLI. */
export function runtimeConnectionLabel(runtime: Runtime): string {
  if (runtime.kind === "sidecar") return msg("原生连接");
  if (runtime.kind === "acp") return "ACP";
  return msg("一次性执行");
}

const adapterRank = (runtime: Runtime) => {
  if (runtime.kind === "sidecar") return 1;
  if (runtime.kind === "acp") return 2;
  return 3;
};

const statusRank: Record<Runtime["status"], number> = {
  ready: 0,
  unauthenticated: 1,
  outdated: 2,
  error: 3,
  unprobed: 4,
  missing: 5,
};

/** One product-level CLI with sidecar/ACP/one-shot kept as advanced variants. */
export function productCliGroups(runtimes: readonly Runtime[]): ProductCliGroup[] {
  const identityKey = (id: string) => cliIdentity(id).family;
  const grouped = new Map<string, Runtime[]>();
  for (const runtime of runtimes) {
    const key = identityKey(runtime.id) ?? `runtime:${runtime.key}`;
    const current = grouped.get(key) ?? [];
    current.push(runtime);
    grouped.set(key, current);
  }
  const rank = (key: string) => {
    const direct = FIRST_CLASS.findIndex((id) => identityKey(id) === key);
    return direct < 0 ? FIRST_CLASS.length : direct;
  };
  return [...grouped]
    .map(([key, variants]) => {
      const preferred = FIRST_CLASS.find((id) => identityKey(id) === key);
      const ordered = [...variants].sort(
        (a, b) =>
          Number(a.id !== preferred) - Number(b.id !== preferred) ||
          adapterRank(a) - adapterRank(b) ||
          statusRank[a.status] - statusRank[b.status] ||
          a.id.localeCompare(b.id),
      );
      const identity = cliIdentity(ordered[0]!.id);
      return {
        key,
        name: identity.family ? identity.name : ordered[0]!.name,
        primary: ordered[0]!,
        runtimes: ordered,
      };
    })
    .sort((a, b) => rank(a.key) - rank(b.key) || a.name.localeCompare(b.name));
}

export function firstClassRuntimes(runtimes: readonly Runtime[]): Runtime[] {
  return productCliGroups(runtimes).map((group) => ({ ...group.primary, name: group.name }));
}

/**
 * The catalog for the screens before the board, probed once if this Host has
 * never probed it. The real Host caches what the probes found, so a second
 * launch has the answer already and nothing runs.
 */
export function useRuntimeCatalog(): { runtimes: Runtime[]; probing: boolean } {
  const s = useStore();
  const runtimes = firstClassRuntimes(s.runtimes);
  const unprobed = runtimes.some((r) => r.status === "unprobed");
  const [probing, setProbing] = useState(false);
  const asked = useRef(false);
  const probe = s.probeRuntimes;
  useEffect(() => {
    if (asked.current || !unprobed) return;
    asked.current = true;
    setProbing(true);
    void probe(undefined, { silent: true }).finally(() => setProbing(false));
  }, [unprobed, probe]);
  return { runtimes, probing };
}

const DOT = {
  ready: "bg-green",
  missing: "bg-text-4",
  unauthenticated: "bg-amber",
  outdated: "bg-amber",
  error: "bg-red",
  unprobed: "bg-text-4",
} as const;

const WORD = {
  ready: "text-green",
  missing: "text-text-3",
  unauthenticated: "text-amber",
  outdated: "text-amber",
  error: "text-red",
  unprobed: "text-text-3",
} as const;

/** 可用 / 未登录 / 未安装 / 版本过旧 / 出错, each with its coloured dot. */
export function RuntimeStatusWord({ status }: { status: Runtime["status"] }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[12px]",
        WORD[status],
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-full", DOT[status])} />
      {msg(RUNTIME_STATUS[status].label)}
    </span>
  );
}

/** Canonical terminal login command per known CLI family. */
const LOGIN_COMMAND: Record<KnownCliKey, string> = {
  claude: "claude auth login",
  codex: "codex login",
  dsh: "dsh login",
  antigravity: "agy auth login",
  opencode: "opencode auth login",
  cursor: "cursor-agent login",
  copilot: "copilot login",
  kimi: "kimi login",
  hermes: "hermes login",
  kiro: "kiro-cli login",
  pi: "pi",
};

/** Terminal login command for a known CLI runtime, regardless of probe status. */
export function loginCommand(r: Pick<Runtime, "id" | "key">): string | null {
  const family = cliIdentity(r.id).family ?? cliIdentity(r.key).family;
  return family ? LOGIN_COMMAND[family] : null;
}

/** Reject free-form prose so `<CopyCommand>` only receives a runnable shell command. */
function looksLikeShellCommand(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 80 || /[\r\n]/.test(trimmed)) return false;
  if (/[\u4e00-\u9fff.,:;!?()]/u.test(trimmed)) return false;
  return /^[a-z0-9._/-]+(?:\s+[a-z0-9._/@=:-]+)*$/iu.test(trimmed);
}

/** What a logged-out CLI needs typed at it, or `null` when nothing is to be done here. */
export function loginHint(r: Runtime): string | null {
  if (r.status !== "unauthenticated") return null;
  const known = loginCommand(r);
  if (known) return known;
  const message = r.message?.trim();
  return message && looksLikeShellCommand(message) ? message : null;
}

/** Why a CLI that is installed still cannot be used, in its own words. */
function reason(r: Runtime): string | null {
  if (r.status === "outdated" || r.status === "error") {
    return r.message?.trim() ? r.message.trim() : null;
  }
  if (r.status === "unauthenticated" && !loginHint(r)) {
    return r.message?.trim() ? r.message.trim() : null;
  }
  return null;
}

/** A command to run in a terminal, with the button that puts it on the clipboard. */
export function CopyCommand({ text, className }: { text: string; className?: string }) {
  const s = useStore();
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1", className)}>
      <code
        title={text}
        className="min-w-0 truncate rounded bg-block px-1.5 py-0.5 font-mono text-[11px] text-text-2"
      >
        {text}
      </code>
      <Tooltip label={msg("复制 {0}", text)}>
        <button
          type="button"
          aria-label={msg("复制 {0}", text)}
          className="shrink-0 text-text-3"
          onClick={() => s.copy(text)}
        >
          <IconCopy size={13} />
        </button>
      </Tooltip>
    </span>
  );
}

/** The bar a row shows while its probe is in flight, or before anything probed it. */
function ProbeSkeleton() {
  return (
    <span
      role="status"
      aria-label={msg("正在探测")}
      className="h-2 w-[92px] shrink-0 animate-pulse rounded-full bg-block"
    />
  );
}

/**
 * One CLI as a 40px line: what it is called, whether it can be used, and the
 * one thing to do about it when it cannot. `dim` is the disabled form the
 * guided flow lists under the cards it can offer.
 */
export function RuntimeLine({
  r,
  probing,
  dim,
}: {
  r: Runtime;
  probing?: boolean | undefined;
  dim?: boolean | undefined;
}) {
  const hint = loginHint(r);
  const why = reason(r);
  const waiting = probing || r.status === "unprobed";
  return (
    <div
      data-runtime={r.id}
      aria-disabled={dim || undefined}
      className={cn(
        "flex h-10 items-center gap-2.5 px-3 [&:not(:last-child)]:border-b [&:not(:last-child)]:border-line-1",
        dim && "opacity-70",
      )}
    >
      <CliMark runtime={r.id} size={dim ? 20 : 24} />
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium">{r.name}</span>
      {waiting ? (
        <ProbeSkeleton />
      ) : (
        <>
          {hint && <CopyCommand text={hint} className="max-w-[46%]" />}
          {why && (
            <span className="min-w-0 max-w-[46%] truncate text-[11.5px] text-text-3" title={why}>
              {why}
            </span>
          )}
          {r.version && (
            <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-text-3">
              {r.version}
            </span>
          )}
          <RuntimeStatusWord status={r.status} />
        </>
      )}
    </div>
  );
}

/** The catalog as a single bordered list of lines. */
export function RuntimeLines({
  runtimes,
  probing,
  dim,
}: {
  runtimes: readonly Runtime[];
  probing?: boolean | undefined;
  dim?: boolean | undefined;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-line-1 bg-panel">
      {runtimes.map((r) => (
        <RuntimeLine key={r.id} r={r} probing={probing} dim={dim} />
      ))}
    </div>
  );
}
