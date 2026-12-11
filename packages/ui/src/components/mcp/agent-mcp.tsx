// Three sources and precedence derive from Multica 00e24a8 packages/views/agents/components/tabs/mcp-config-tab.tsx.
import type {
  AgentMcpConfig,
  AgentMcpView,
  McpCheckResult,
  McpInventoryEntry,
  McpServerInput,
} from "@align/contracts";
import { Checkbox, Select } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { Button, SectionLabel } from "../primitives.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import { McpEditor } from "./editor.js";
import { McpCheck } from "./check-result.js";
const reason = (row: McpInventoryEntry) =>
  row.reason === "overridden"
    ? msg("已被同名配置覆盖")
    : row.reason === "excluded"
      ? msg("该 Agent 已排除")
      : row.reason === "missing"
        ? msg("未登记，绑定仍保留")
        : row.reason === "unsupported-transport"
          ? msg("当前运行时不支持此 MCP 连接方式")
          : row.reason === "disabled"
            ? msg("已停用")
            : row.effective
              ? msg("执行时生效")
              : msg("未绑定");
const errorText = (cause: unknown, fallback: string) =>
  cause instanceof Error && cause.message.trim() ? cause.message.trim() : fallback;

export function AgentMcp({ agentId }: { agentId: string }) {
  const s = useStore(),
    scopeKey = `${s.project?.repoRoot}:${agentId}`,
    scope = useRef(scopeKey);
  scope.current = scopeKey;
  const client = useRef(s);
  client.current = s;
  const [view, setView] = useState<AgentMcpView | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<McpServerInput | null | undefined>(undefined),
    [result, setResult] = useState<McpCheckResult | null>(null);
  const read = async () => {
    const next = await s.agentMcp(agentId);
    if (scope.current === scopeKey) setView(next);
  };
  useEffect(() => {
    let live = true;
    setView(null);
    setBusy(false);
    setError(null);
    setEditing(undefined);
    setResult(null);
    void client.current.agentMcp(agentId).then(
      (confirmed) => {
        if (live) setView(confirmed);
      },
      (cause) => {
        if (live) setError(errorText(cause, msg("MCP 操作失败，请检查配置并刷新当前版本。")));
      },
    );
    return () => {
      live = false;
    };
  }, [scopeKey, agentId]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      if (scope.current === scopeKey)
        setError(errorText(cause, msg("MCP 操作失败，请检查配置并刷新当前版本。")));
    } finally {
      if (scope.current === scopeKey) setBusy(false);
    }
  };
  const save = async (config: AgentMcpConfig) => {
    if (!view) return;
    const next = await s.setAgentMcp(agentId, config, view.revision);
    if (scope.current === scopeKey) {
      setView(next);
      setResult(null);
    }
  };
  const check = (row: McpInventoryEntry) =>
    void run(async () => {
      if (!view) return;
      const checked = await s.checkMcpServer({
        source: "effective",
        agentId,
        name: row.name,
        revision: view.revision,
      });
      if (scope.current === scopeKey) setResult(checked);
    });
  const status = (row: McpInventoryEntry) => (
    <span className="min-w-0 flex-1 truncate text-xs text-text-3">
      {row.transport === "http" ? "Streamable HTTP" : row.transport.toUpperCase()} · {reason(row)}
    </span>
  );
  const unboundWorkspace = view
    ? view.inventory.filter((row) => row.source === "workspace" && row.reason === "unbound")
    : [];
  const boundWorkspace = view
    ? view.inventory.filter((row) => row.source === "workspace" && row.reason !== "unbound")
    : [];
  const agentOwned = view ? view.inventory.filter((row) => row.source === "agent") : [];
  const nativeRows = view ? view.inventory.filter((row) => row.source === "native") : [];

  return (
    <section aria-label="MCP" className="flex min-w-0 flex-col gap-5">
      <div className="flex min-w-0 items-center gap-2">
        <SectionLabel>MCP</SectionLabel>
        <span className="flex-1" />
        <Button size="xs" disabled={busy} onClick={() => void run(read)}>
          {msg("刷新")}
        </Button>
        <Button size="xs" onClick={() => s.go("mcp")}>
          {msg("管理项目 MCP")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="break-words text-xs text-red">
          {error}
        </p>
      )}
      {!view ? (
        <p role="status">{msg("加载中…")}</p>
      ) : (
        <>
          <section className="min-w-0 space-y-2 rounded-xl border border-line-1 bg-panel p-4">
            <div className="flex min-w-0 items-center gap-2">
              <h4 className="min-w-0 flex-1 truncate text-[13.5px] font-medium text-text-1">
                {msg("Agent 专属服务")}
              </h4>
              <Button
                size="xs"
                disabled={busy || !(view.capabilities.stdio || view.capabilities.http)}
                onClick={() => setEditing(null)}
              >
                {msg("添加 MCP 服务")}
              </Button>
            </div>
            {agentOwned.length === 0 ? (
              <p className="text-[12px] text-text-3">
                {msg("暂未添加专属 MCP，可按需为此智能体单独挂载。")}
              </p>
            ) : (
              agentOwned.map((row) => {
                const server = view.config.managed.find((item) => item.id === row.id)!;
                return (
                  <div
                    key={row.id}
                    className="flex min-w-0 flex-wrap items-center gap-2 border-t border-line-1 pt-2.5"
                  >
                    <Checkbox
                      label={row.name}
                      checked={server.enabled}
                      disabled={busy}
                      onChange={(e) => {
                        const enabled = e.currentTarget.checked;
                        void run(() =>
                          save({
                            ...view.config,
                            managed: view.config.managed.map((item) =>
                              item.id === row.id ? { ...item, enabled } : item,
                            ),
                          }),
                        );
                      }}
                    />
                    {status(row)}
                    <Button size="xs" disabled={busy} onClick={() => setEditing(server)}>
                      {msg("编辑")}
                    </Button>
                    <Button size="xs" disabled={busy || !row.effective} onClick={() => check(row)}>
                      {msg("检查 MCP")}
                    </Button>
                    <Button
                      size="xs"
                      disabled={busy}
                      onClick={() =>
                        void run(() =>
                          save({
                            ...view.config,
                            managed: view.config.managed.filter((item) => item.id !== row.id),
                          }),
                        )
                      }
                    >
                      {msg("移除")}
                    </Button>
                  </div>
                );
              })
            )}
          </section>

          <section className="min-w-0 space-y-2 rounded-xl border border-line-1 bg-panel p-4">
            <h4 className="min-w-0 truncate text-[13.5px] font-medium text-text-1">
              {msg("绑定的项目服务")}
            </h4>
            {unboundWorkspace.length > 0 ? (
              <Select
                label={msg("添加项目服务")}
                value={null}
                data={unboundWorkspace.map((row) => ({ value: row.id, label: row.name }))}
                disabled={busy || !(view.capabilities.stdio || view.capabilities.http)}
                onChange={(serverId) => {
                  if (serverId)
                    void run(() =>
                      save({
                        ...view.config,
                        bindings: [...view.config.bindings, { serverId, enabled: true }],
                      }),
                    );
                }}
              />
            ) : boundWorkspace.length === 0 ? (
              <p className="text-[12px] text-text-3">
                {msg("项目尚未登记共享 MCP，可点击右上角「管理项目 MCP」统一登记。")}
              </p>
            ) : null}
            {boundWorkspace.map((row) => (
              <div
                key={row.id}
                className="flex min-w-0 flex-wrap items-center gap-2 border-t border-line-1 pt-2.5"
              >
                <Checkbox
                  label={row.name}
                  checked={view.config.bindings.some((b) => b.serverId === row.id && b.enabled)}
                  disabled={busy || row.reason === "missing"}
                  onChange={(e) => {
                    const enabled = e.currentTarget.checked;
                    void run(() =>
                      save({
                        ...view.config,
                        bindings: view.config.bindings.map((b) =>
                          b.serverId === row.id ? { ...b, enabled } : b,
                        ),
                      }),
                    );
                  }}
                />
                {status(row)}
                <Button size="xs" disabled={busy || !row.effective} onClick={() => check(row)}>
                  {msg("检查 MCP")}
                </Button>
                <Button
                  size="xs"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      save({
                        ...view.config,
                        bindings: view.config.bindings.filter((b) => b.serverId !== row.id),
                      }),
                    )
                  }
                >
                  {msg("解绑")}
                </Button>
              </div>
            ))}
          </section>

          <section className="min-w-0 space-y-2.5 rounded-xl border border-line-1 bg-panel p-4">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h4 className="min-w-0 truncate text-[13.5px] font-medium text-text-1">
                {msg("CLI 原生服务")}
              </h4>
              {!view.capabilities.nativeExclusion && (
                <span className="shrink-0 whitespace-nowrap rounded-md bg-tint-green px-2 py-0.5 text-[11px] font-medium text-green">
                  {msg("默认继承生效")}
                </span>
              )}
            </div>
            <p className="text-[12px] text-text-3">
              {view.nativeScope === "unsupported"
                ? msg("此 CLI 的原生配置清单尚不支持")
                : !view.capabilities.nativeExclusion
                  ? msg(
                      "直接沿用本机 CLI 已配置的 MCP 服务；该 CLI 协议不支持单次执行排除，因此仅可检查连通性。",
                    )
                  : view.nativeScope === "partial"
                    ? msg("仅继承下方已确认的本地服务；未确认的配置范围不会注入。")
                    : msg("从当前 CLI 配置读取；调整仅影响该 Agent 的下一次执行。")}
            </p>
            {view.warnings.includes("project-approval-unverified") && (
              <p className="text-[12px] text-text-3">
                {msg("项目原生 MCP 的 CLI 批准尚未确认，暂不注入这些服务。")}
              </p>
            )}
            {view.capabilities.nativeExclusion && (
              <Checkbox
                label={msg("继承已发现的原生 MCP")}
                checked={view.config.native.inherit}
                disabled={busy}
                onChange={(e) => {
                  const inherit = e.currentTarget.checked;
                  void run(() =>
                    save({ ...view.config, native: { ...view.config.native, inherit } }),
                  );
                }}
              />
            )}
            {nativeRows.length === 0 ? (
              <p className="text-[12px] text-text-3">{msg("未发现本机 CLI 原生 MCP 服务。")}</p>
            ) : (
              nativeRows.map((row) => (
                <div
                  key={row.id}
                  className="flex min-w-0 flex-wrap items-center gap-2 border-t border-line-1 pt-2.5"
                >
                  {view.capabilities.nativeExclusion ? (
                    <Checkbox
                      label={row.name}
                      checked={
                        view.config.native.inherit &&
                        !view.config.native.excluded.includes(row.name)
                      }
                      disabled={busy || !view.config.native.inherit}
                      onChange={() =>
                        void run(() =>
                          save({
                            ...view.config,
                            native: {
                              ...view.config.native,
                              excluded: view.config.native.excluded.includes(row.name)
                                ? view.config.native.excluded.filter((name) => name !== row.name)
                                : [...view.config.native.excluded, row.name],
                            },
                          }),
                        )
                      }
                    />
                  ) : (
                    <span className="inline-flex min-w-0 items-center gap-2 text-[13px] font-medium text-text-1">
                      <span
                        className={
                          row.effective
                            ? "size-2 shrink-0 rounded-full bg-green"
                            : "size-2 shrink-0 rounded-full bg-text-4"
                        }
                      />
                      <span className="min-w-0 truncate">{row.name}</span>
                    </span>
                  )}
                  {status(row)}
                  <span className="min-w-0 truncate rounded bg-panel-2 px-1.5 py-0.5 font-mono text-[11px] text-text-3">
                    {row.sourceLabel}
                  </span>
                  <Button size="xs" disabled={busy || !row.effective} onClick={() => check(row)}>
                    {msg("检查 MCP")}
                  </Button>
                </div>
              ))
            )}
          </section>
          <p className="text-xs text-text-3">
            {msg("同名时 Agent 专属配置优先，其次是已启用的项目绑定。Align 内置服务始终保留。")}
          </p>
        </>
      )}
      {result && <McpCheck result={result} />}
      {view && editing !== undefined && (
        <McpEditor
          key={editing ? (editing.id ?? editing.name) : "new"}
          {...(editing ? { initial: editing } : {})}
          onClose={() => setEditing(undefined)}
          onSave={async (input) => {
            const server = {
              ...input,
              id: input.id ?? crypto.randomUUID(),
              revision: input.revision ?? "",
            };
            await save({
              ...view.config,
              managed: [...view.config.managed.filter((row) => row.id !== server.id), server],
            });
          }}
        />
      )}
    </section>
  );
}
