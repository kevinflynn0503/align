/** Split a verbose CLI stderr failure into one crisp summary line + collapsible raw details. */
export function splitErrorSummary(
  text: string,
  explicitError?: string,
): { headline: string; detail?: string } {
  if (explicitError) return { headline: text, detail: explicitError };
  const stderrAt = text.search(
    /;\s*(?:codex|claude|opencode|kiro|cursor|copilot|kimi|hermes|pi|antigravity)?\s*stderr:/i,
  );
  if (stderrAt > 0) {
    const rawHead = text.slice(0, stderrAt).trim();
    const cleanedHead = rawHead.replace(/\s*\(last activity:[^)]*\)\s*$/i, "").trim();
    return { headline: cleanedHead || rawHead, detail: text };
  }
  const newlineAt = text.indexOf("\n");
  if (newlineAt > 0) {
    return { headline: text.slice(0, newlineAt).trim(), detail: text };
  }
  if (text.length > 220) {
    return { headline: `${text.slice(0, 180).trim()}…`, detail: text };
  }
  return { headline: text };
}
