// Three-source MCP management derives from Multica 00e24a8; project registration remains Align-owned.
import type { McpServerInput, McpServerRegistration, McpCheckResult } from "@align/contracts";
import { Checkbox, Menu } from "@mantine/core";
import { IconDots, IconPlugConnected, IconRefresh } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { ConfirmModal } from "../../components/confirm-modal.js";
import { Button, IconButton } from "../../components/primitives.js";
import { McpEditor } from "../../components/mcp/editor.js";
import { McpCheck } from "../../components/mcp/check-result.js";
import { NativeMcpDiscovery } from "../../components/mcp/native-discovery.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
const errorText = (cause: unknown, fallback: string) =>
  cause instanceof Error && cause.message.trim() ? cause.message.trim() : fallback;

export function ExtensionsMcp() {
  const s = useStore(),
    root = s.project?.repoRoot,
    scope = useRef(root);
  scope.current = root;
  const client = useRef(s);
  client.current = s;
  const [servers, setServers] = useState<readonly McpServerRegistration[]>([]),
    [scanning, setScanning] = useState(false),
    [editing, setEditing] = useState<McpServerInput | null | undefined>(undefined);
  const [removing, setRemoving] = useState<{
    server: McpServerRegistration;
    members: number;
  } | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [result, setResult] = useState<McpCheckResult | null>(null);
  const read = async () => {
    const rows = await s.mcpServers();
    if (scope.current === root) setServers(rows);
  };
  useEffect(() => {
    let live = true;
    setServers([]);
    setEditing(undefined);
    setResult(null);
    setError(null);
    setBusy(false);
    void client.current.mcpServers().then(
      (rows) => {
        if (live) setServers(rows);
      },
      (cause) => {
        if (live)
          setError(errorText(cause, msg("MCP 操作失败，请刷新版本；移除服务前需先解绑小队成员。")));
      },
    );
    return () => {
      live = false;
    };
  }, [root]);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      if (scope.current === root)
        setError(errorText(cause, msg("MCP 操作失败，请刷新版本；移除服务前需先解绑小队成员。")));
    } finally {
      if (scope.current === root) setBusy(false);
    }
  };
  /** How many team members have this server bound; read before the confirmation opens. */
  const askRemove = (server: McpServerRegistration) =>
    void run(async () => {
      const views = await Promise.allSettled(s.agents.map((a) => s.agentMcp(a.id)));
      const members = views.filter(
        (v) =>
          v.status === "fulfilled" && v.value.config.bindings.some((b) => b.serverId === server.id),
      ).length;
      if (scope.current === root) setRemoving({ server, members });
    });
  return (
    <div className="min-w-0 space-y-4 py-3">
      <div className="flex min-w-0 items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{msg("项目 MCP 服务")}</h3>
        <Button variant="secondary" onClick={() => setScanning(true)} disabled={busy}>
          {msg("扫描本机")}
        </Button>
        <Button onClick={() => setEditing(null)} disabled={busy}>
          {msg("添加 MCP 服务")}
        </Button>
        <IconButton label={msg("刷新")} onClick={() => void run(read)} disabled={busy}>
          <IconRefresh size={15} />
        </IconButton>
      </div>
      <p className="text-xs text-text-3">
        {msg("扫描本机已有配置，或添加项目服务，再为小队成员选择使用的能力。")}
      </p>
      {servers.map((server) => (
        <div
          key={server.id}
          className="flex min-w-0 items-center gap-3 rounded-xl border border-line-1 px-4 py-4"
        >
          <IconPlugConnected size={20} className="shrink-0 text-text-3" />
          <span className="min-w-0 flex-1 truncate text-sm">{server.name}</span>
          <span className="shrink-0 whitespace-nowrap text-[11px] text-text-3">
            {server.definition.transport === "http" ? "Streamable HTTP" : "STDIO"}
          </span>
          <Checkbox
            aria-label={`${msg("启用 MCP")} ${server.name}`}
            checked={server.enabled}
            disabled={busy}
            onChange={(e) => {
              const enabled = e.currentTarget.checked;
              void run(async () => {
                await s.saveMcpServer({ ...server, enabled });
                await read();
              });
            }}
          />
          <Menu position="bottom-end" width={180}>
            <Menu.Target>
              <IconButton label={msg("MCP 操作：{0}", server.name)} disabled={busy}>
                <IconDots size={17} />
              </IconButton>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item disabled={busy} onClick={() => setEditing(server)}>
                {msg("编辑")}
              </Menu.Item>
              <Menu.Item
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const checked = await s.checkMcpServer({
                      source: "workspace",
                      serverId: server.id,
                      revision: server.revision,
                    });
                    if (scope.current === root) setResult(checked);
                  })
                }
              >
                {msg("检查 MCP")}
              </Menu.Item>
              <Menu.Item color="red" disabled={busy} onClick={() => askRemove(server)}>
                {msg("移除")}
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </div>
      ))}
      {!servers.length && <p className="text-xs text-text-3">{msg("项目里还没有登记 MCP 服务")}</p>}
      {error && (
        <p role="alert" className="break-words text-xs text-red">
          {error}
        </p>
      )}
      <ConfirmModal
        opened={removing !== null}
        title={msg("移除 MCP 服务")}
        confirmLabel={msg("移除")}
        onConfirm={() => {
          const target = removing?.server;
          if (!target) return;
          void run(async () => {
            await s.removeMcpServer(target.id, target.revision);
            await read();
          });
        }}
        onClose={() => setRemoving(null)}
      >
        <p>{msg("将移除 MCP 服务「{0}」。", removing?.server.name ?? "")}</p>
        <p>
          {removing && removing.members > 0
            ? msg(
                "有 {0} 位成员正在使用它，需要先在成员的 MCP 设置里解绑，否则无法移除。",
                removing.members,
              )
            : msg("目前没有成员使用它。")}
        </p>
      </ConfirmModal>
      {scanning && <NativeMcpDiscovery key={root} onClose={() => setScanning(false)} />}
      {result && <McpCheck result={result} />}
      {editing !== undefined && (
        <McpEditor
          key={`${root}:${editing?.id ?? "new"}`}
          {...(editing ? { initial: editing } : {})}
          onClose={() => setEditing(undefined)}
          onSave={async (input) => {
            await s.saveMcpServer(input);
            await read();
          }}
        />
      )}
    </div>
  );
}
