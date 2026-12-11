import { Modal } from "@mantine/core";
import type { RuntimeMcpDiscovery } from "@align/contracts";
import { useEffect, useRef, useState } from "react";
import { useRuntimeInventory, useStore } from "../../store.js";
import { msg } from "../../lib/i18n.js";
import { Button } from "../primitives.js";

type Scan = { runtimeId: string; name: string; result?: RuntimeMcpDiscovery; failed?: boolean };
function sourceLabel(source: string) {
  if (source.startsWith("plugin:")) return `${msg("插件配置")} · ${source.slice(7)}`;
  return source === "project"
    ? msg("项目配置")
    : source === "local"
      ? msg("本地配置")
      : msg("用户配置");
}

/** Read-only discovery. The native files remain owned by their CLI. */
export function NativeMcpDiscovery({ onClose }: { onClose: () => void }) {
  const store = useStore(),
    inventory = useRuntimeInventory(),
    root = store.project?.repoRoot;
  const runtimeIds = store.runtimes.map((runtime) => runtime.id).join("\n");
  const client = useRef(store);
  client.current = store;
  const epoch = useRef(0);
  const [scans, setScans] = useState<Scan[]>([]),
    [busy, setBusy] = useState(false);
  const scan = async () => {
    const ticket = ++epoch.current;
    setBusy(true);
    setScans([]);
    const runtimes = client.current.runtimes.filter(
      (runtime, index, all) => all.findIndex((item) => item.key === runtime.key) === index,
    );
    const results = await Promise.all(
      runtimes.map(async (runtime): Promise<Scan> => {
        try {
          return {
            runtimeId: runtime.id,
            name: runtime.name,
            result: await client.current.runtimeMcp(runtime.id),
          };
        } catch {
          return { runtimeId: runtime.id, name: runtime.name, failed: true };
        }
      }),
    );
    if (ticket === epoch.current) {
      setScans(results);
      setBusy(false);
    }
  };
  useEffect(() => {
    void scan();
    return () => {
      epoch.current++;
    };
  }, [root, runtimeIds]);
  return (
    <Modal opened onClose={onClose} centered size="lg" title={msg("扫描本机 MCP")}>
      <div className="flex min-w-0 flex-col gap-4">
        <p className="text-[13px] leading-relaxed text-text-3">
          {msg("扫描 CLI 配置，发现已经配置的 MCP。成员仍按自己的能力设置继承或排除这些服务。")}
        </p>
        {(busy || inventory.isPending) && <p role="status">{msg("正在扫描本机配置…")}</p>}
        {inventory.error && (
          <p role="alert" className="text-xs text-red">
            {msg("扫描失败，请重试")}
          </p>
        )}
        {!busy && !inventory.isPending && !inventory.error && scans.length === 0 && (
          <p role="status">{msg("还没有可扫描的 CLI")}</p>
        )}
        <div className="max-h-[55vh] space-y-3 overflow-y-auto">
          {scans.map(({ runtimeId, name, result, failed }) => (
            <section
              key={runtimeId}
              aria-label={name}
              className="rounded-xl border border-line-1 p-4"
            >
              <h3 className="mb-3 min-w-0 truncate text-[13px] font-medium">{name}</h3>
              {failed ? (
                <p role="alert" className="text-xs text-red">
                  {msg("扫描失败，请重试")}
                </p>
              ) : result?.scope === "unsupported" ? (
                <p className="text-xs text-text-3">{msg("该 CLI 的配置发现暂不支持")}</p>
              ) : (
                <>
                  {(result?.scope === "partial" || !!result?.warnings.length) && (
                    <p role="status" className="mb-2 text-xs text-text-3">
                      {msg("部分来源尚未确认，请在对应 CLI 中检查配置与授权。")}
                    </p>
                  )}
                  {!result?.items.length && (
                    <p className="text-xs text-text-3">{msg("未发现 MCP 服务")}</p>
                  )}
                  {result?.items.map((item) => (
                    <div key={item.id} className="flex min-w-0 items-center gap-3 py-2">
                      <div className="min-w-0 flex-1">
                        <p className="min-w-0 truncate text-[13px]">{item.name}</p>
                        <p className="min-w-0 truncate text-xs text-text-3">
                          {sourceLabel(item.sourceLabel)} · {item.transport.toUpperCase()}
                        </p>
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-xs text-text-3">
                        {item.enabled ? msg("配置已启用") : msg("已关闭或待授权")}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </section>
          ))}
        </div>
        <div className="flex min-w-0 justify-end gap-2">
          <Button
            disabled={busy || inventory.isPending}
            onClick={() =>
              void (async () => {
                if (inventory.error && (await inventory.refetch()).error) return;
                await scan();
              })()
            }
          >
            {msg("重新扫描")}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              store.go("agents");
            }}
          >
            {msg("在小队中配置")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
