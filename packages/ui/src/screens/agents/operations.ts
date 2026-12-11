import { msg } from "../../lib/i18n.js";

export function agentOperationError(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  if (reason.includes("Development bridge capability is required"))
    return msg("本地开发桥授权令牌已失效，请使用终端最新链接刷新页面。");
  if (reason.includes("Agent environment references"))
    return msg("请使用受支持的凭据目标名称与本机变量名。");
  if (reason.includes("Agent avatar")) return msg("头像请使用 1–3 个文字或一个表情。");
  if (reason === "Invalid Agent description") return msg("简介最多 2000 个字符，不能包含空字符。");
  return /AGENT_HAS_LIVE_RUNS|Agent has an active execution; stop it before archiving/.test(reason)
    ? msg("这个智能体仍有未结束的执行，请先停止后再归档。")
    : reason;
}
