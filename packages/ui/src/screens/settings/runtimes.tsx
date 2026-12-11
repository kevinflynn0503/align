import { TextInput } from "@mantine/core";
import { IconChevronRight, IconRefresh } from "@tabler/icons-react";
import { useState } from "react";

import { CliMark } from "../../components/brand.js";
import {
  productCliGroups,
  type ProductCliGroup,
  runtimeConnectionLabel,
} from "../../components/runtime-lines.js";
import { Button, Chip, Text } from "../../components/primitives.js";
import { RUNTIME_STATUS, type Runtime } from "../../data/model.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { type Store, useStore } from "../../store.js";
import { RuntimeEnvEditor } from "./runtime-env.js";
import { ROW } from "./row.js";

const STATUS_TEXT = {
  ready: "text-green",
  missing: "text-text-3",
  unauthenticated: "text-amber",
  outdated: "text-amber",
  error: "text-red",
  unprobed: "text-text-3",
} as const;

export function RuntimeStatusChip({ status }: { status: Runtime["status"] }) {
  return (
    <Chip className={cn("h-[18px] px-1.5 text-[11px] font-medium", STATUS_TEXT[status])}>
      {msg(RUNTIME_STATUS[status].label)}
    </Chip>
  );
}

export function RuntimesSettings() {
  const s = useStore();
  const groups = productCliGroups(s.runtimes);
  const [probing, setProbing] = useState<string | null>(null);
  const probe = async (key: string, ids?: string[]) => {
    setProbing(key);
    try {
      await s.probeRuntimes(ids);
    } finally {
      setProbing(null);
    }
  };
  const latest = s.runtimes.map((runtime) => runtime.probed).find(Boolean);
  return (
    <>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("AI 编程工具")}</p>
          <p className="truncate text-[11.5px] text-text-3">
            {latest
              ? msg("上次检查 {0}。每个工具只显示一次，连接方式在详情里。", latest)
              : msg("尚未检查本机工具。每个工具只显示一次，连接方式在详情里。")}
          </p>
        </div>
        <Button
          variant="secondary"
          size="xs"
          leftSection={<IconRefresh size={13} />}
          loading={probing === "all"}
          disabled={probing !== null && probing !== "all"}
          onClick={() => void probe("all")}
        >
          {msg("检查全部")}
        </Button>
      </div>
      {groups.map((group) => (
        <ProductRuntimeRow
          key={group.key}
          group={group}
          probing={probing === group.key}
          busy={probing !== null}
          onProbe={() =>
            void probe(
              group.key,
              group.runtimes.map((runtime) => runtime.id),
            )
          }
        />
      ))}
    </>
  );
}

function ProductRuntimeRow({
  group,
  probing,
  busy,
  onProbe,
}: {
  group: ProductCliGroup;
  probing: boolean;
  busy: boolean;
  onProbe: () => void;
}) {
  const primary = group.primary;
  return (
    <div className="py-3" data-cli={group.key} aria-busy={probing || undefined}>
      <div className="flex min-w-0 items-center gap-2.5">
        <CliMark runtime={primary.id} size={24} />
        <span className="min-w-0 flex-1 truncate font-medium">{group.name}</span>
        {primary.version && (
          <span className="shrink-0 whitespace-nowrap font-mono text-[11px] text-text-3">
            {primary.version}
          </span>
        )}
        <RuntimeStatusChip status={primary.status} />
        <Button
          variant="ghost"
          size="xs"
          leftSection={<IconRefresh size={13} />}
          loading={probing}
          disabled={busy && !probing}
          onClick={onProbe}
        >
          {msg("检查")}
        </Button>
      </div>
      <details className="group/runtime mt-2 pl-[34px]">
        <summary className="flex h-7 min-w-0 cursor-pointer list-none items-center gap-1.5 text-[11.5px] text-text-3">
          <IconChevronRight
            size={13}
            className="shrink-0 transition-transform group-open/runtime:rotate-90"
          />
          <span className="min-w-0 truncate">
            {group.runtimes.length > 1
              ? msg("{0} 种连接方式与高级设置", group.runtimes.length)
              : msg("连接与高级设置")}
          </span>
        </summary>
        <div className="mt-2 divide-y divide-line-1 rounded-lg bg-block px-3">
          {group.runtimes.map((runtime) => (
            <RuntimeVariant key={runtime.id} runtime={runtime} />
          ))}
        </div>
      </details>
    </div>
  );
}

function RuntimeVariant({ runtime }: { runtime: Store["runtimes"][number] }) {
  const s = useStore();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? runtime.binaryOverride ?? "";
  const commit = () => {
    if (draft !== null && draft.trim() !== (runtime.binaryOverride ?? ""))
      s.setRuntimeBinary(runtime.id, draft.trim() || null);
    setDraft(null);
  };
  return (
    <section className="py-3" data-runtime={runtime.id}>
      <div className="flex min-w-0 items-center gap-2">
        <Text className="font-medium">{runtimeConnectionLabel(runtime)}</Text>
        <RuntimeStatusChip status={runtime.status} />
        {runtime.version && (
          <Text tone={3} mono className="shrink-0 text-[11px]">
            {runtime.version}
          </Text>
        )}
        <span className="flex-1" />
        <Text tone={4} mono className="shrink-0 text-[10.5px]">
          {runtime.id}
        </Text>
      </div>
      {(runtime.binary || runtime.message) && (
        <div className="mt-1.5 min-w-0 text-[11px] text-text-3">
          {runtime.binary && (
            <p className="truncate font-mono" title={runtime.binary}>
              {runtime.binary}
            </p>
          )}
          {runtime.message && <p className="mt-1 break-words leading-relaxed">{runtime.message}</p>}
        </div>
      )}
      <div className="mt-2.5 space-y-2">
        <TextInput
          size="xs"
          aria-label={msg("指定 {0} 的二进制", runtime.name)}
          placeholder={msg("指定二进制…")}
          value={value}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") setDraft(null);
          }}
          styles={{ input: { fontFamily: "var(--font-mono)", fontSize: 11.5 } }}
        />
        <RuntimeEnvEditor r={runtime} />
      </div>
    </section>
  );
}
