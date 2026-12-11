import type { McpCheckResult } from "@align/contracts";
import { msg } from "../../lib/i18n.js";
export function McpCheck({ result }: { result: McpCheckResult }) {
  return (
    <div className="min-w-0 space-y-2 text-xs">
      <p role="status" className="min-w-0 truncate">
        {result.name}:{" "}
        {result.status === "ready"
          ? msg("MCP 检查通过")
          : result.error === "auth"
            ? msg("MCP 需要认证，请检查请求头引用。")
            : result.error === "timeout"
              ? msg("MCP 检查超时")
              : result.status === "unsupported"
                ? msg("当前运行时不支持此 MCP 连接方式")
                : msg("MCP 检查未通过：{0}", result.error ?? result.status)}
      </p>
      {result.status === "ready" && (
        <p className="min-w-0 truncate text-text-3">
          {msg("发现 {0} 个工具", result.toolCount ?? 0)}
        </p>
      )}
      {result.tools?.map((tool) => (
        <details key={tool.name} className="min-w-0 rounded-md border border-line-1 p-2">
          <summary className="min-w-0 cursor-pointer truncate">{tool.name}</summary>
          {tool.description && <p className="py-2 text-text-3">{tool.description}</p>}
          <pre className="max-h-60 overflow-auto whitespace-pre-wrap break-words text-[11px]">
            {JSON.stringify(tool.inputSchema, null, 2)}
          </pre>
        </details>
      ))}
    </div>
  );
}
