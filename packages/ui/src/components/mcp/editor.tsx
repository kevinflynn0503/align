// Interaction derived from Multica 00e24a8 packages/views/agents/components/tabs/mcp-server-dialog.tsx.
// Align uses one canonical reference-only DTO and the existing Mantine design system.
import { mcpDefinition, mcpName, type McpServerInput } from "@align/contracts";
import { Checkbox, Modal, Textarea, TextInput } from "@mantine/core";
import { useState } from "react";
import { Button, Segment } from "../primitives.js";
import { msg } from "../../lib/i18n.js";
const pairs = (text: string) => {
  const result: Record<string, string> = {};
  for (const line of text.split("\n").filter((line) => line.trim())) {
    const i = line.indexOf("="),
      key = line.slice(0, i).trim(),
      value = line.slice(i + 1).trim();
    if (i < 1 || !value || Object.hasOwn(result, key)) throw new Error("invalid reference");
    result[key] = value;
  }
  return result;
};
const lines = (values: Readonly<Record<string, string>>) =>
  Object.entries(values)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
const errorText = (cause: unknown, fallback: string) =>
  cause instanceof Error && cause.message.trim() ? cause.message.trim() : fallback;
export function McpEditor({
  initial,
  onSave,
  onClose,
}: {
  initial?: McpServerInput;
  onSave(input: McpServerInput): Promise<void>;
  onClose(): void;
}) {
  const original = initial?.definition ?? {
    transport: "stdio" as const,
    command: "",
    args: [],
    env: {},
  };
  const [name, setName] = useState(initial?.name ?? ""),
    [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [mode, setMode] = useState<"form" | "json">("form"),
    [transport, setTransport] = useState(original.transport);
  const [command, setCommand] = useState(original.transport === "stdio" ? original.command : "");
  const [args, setArgs] = useState(original.transport === "stdio" ? original.args.join("\n") : "");
  const [env, setEnv] = useState(original.transport === "stdio" ? lines(original.env) : "");
  const [url, setUrl] = useState(original.transport === "http" ? original.url : "");
  const [headers, setHeaders] = useState(
    original.transport === "http" ? lines(original.headers) : "",
  );
  const [json, setJson] = useState(JSON.stringify(original, null, 2)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const form = () =>
    transport === "stdio"
      ? { transport, command, args: args.split("\n").filter(Boolean), env: pairs(env) }
      : { transport, url, headers: pairs(headers) };
  const switchMode = (next: "form" | "json") => {
    setError(null);
    try {
      if (next === "json") setJson(JSON.stringify(form(), null, 2));
      else {
        const parsed = mcpDefinition(JSON.parse(json));
        setTransport(parsed.transport);
        if (parsed.transport === "stdio") {
          setCommand(parsed.command);
          setArgs(parsed.args.join("\n"));
          setEnv(lines(parsed.env));
        } else {
          setUrl(parsed.url);
          setHeaders(lines(parsed.headers));
        }
      }
      setMode(next);
    } catch (cause) {
      setError(errorText(cause, msg("MCP 保存失败，请检查配置、变量名或刷新后的版本。")));
    }
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave({
        ...(initial?.id ? { id: initial.id, revision: initial.revision } : {}),
        name: mcpName(name),
        enabled,
        definition: mode === "json" ? mcpDefinition(JSON.parse(json)) : mcpDefinition(form()),
      });
      onClose();
    } catch (cause) {
      setError(errorText(cause, msg("MCP 保存失败，请检查配置、变量名或刷新后的版本。")));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      opened
      onClose={() => {
        if (!busy) onClose();
      }}
      title={initial ? msg("编辑 MCP 服务") : msg("添加 MCP 服务")}
      centered
      size="lg"
    >
      <div className="flex min-w-0 flex-col gap-4">
        <TextInput
          label={msg("MCP 名称")}
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <Segment
          value={mode}
          onChange={switchMode}
          items={[
            { value: "form", label: msg("可视化") },
            { value: "json", label: "JSON" },
          ]}
        />
        <p className="text-xs text-text-3">
          {msg("环境变量和 HTTP 请求头仅填写来源变量名，不填写密钥；值只在本机连接时读取。")}
        </p>
        <fieldset disabled={busy} className="flex min-w-0 flex-col gap-3 border-0 p-0">
          {mode === "json" ? (
            <Textarea
              label={msg("MCP 配置 JSON")}
              minRows={10}
              autosize
              value={json}
              onChange={(e) => setJson(e.currentTarget.value)}
            />
          ) : (
            <>
              <Segment
                value={transport}
                onChange={setTransport}
                items={[
                  { value: "stdio", label: "STDIO" },
                  { value: "http", label: "Streamable HTTP" },
                ]}
              />
              {transport === "stdio" ? (
                <>
                  <TextInput
                    label={msg("MCP 命令")}
                    value={command}
                    onChange={(e) => setCommand(e.currentTarget.value)}
                  />
                  <Textarea
                    label={msg("MCP 参数（每行一个）")}
                    value={args}
                    onChange={(e) => setArgs(e.currentTarget.value)}
                  />
                  <Textarea
                    label={msg("MCP 环境引用（目标名=来源名，每行一个）")}
                    value={env}
                    onChange={(e) => setEnv(e.currentTarget.value)}
                  />
                </>
              ) : (
                <>
                  <TextInput
                    label={msg("MCP 服务地址")}
                    placeholder="https://example.com/mcp"
                    value={url}
                    onChange={(e) => setUrl(e.currentTarget.value)}
                  />
                  <Textarea
                    label={msg("HTTP 请求头引用（请求头名=来源变量名）")}
                    placeholder="Authorization=MCP_AUTH_HEADER"
                    value={headers}
                    onChange={(e) => setHeaders(e.currentTarget.value)}
                  />
                </>
              )}
              <Checkbox
                label={msg("启用 MCP")}
                checked={enabled}
                onChange={(e) => setEnabled(e.currentTarget.checked)}
              />
            </>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="break-words text-xs text-red">
            {error}
          </p>
        )}
        <div className="flex min-w-0 items-center justify-between gap-3">
          <Button disabled={busy} onClick={() => void save()}>
            {msg("保存 MCP")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
