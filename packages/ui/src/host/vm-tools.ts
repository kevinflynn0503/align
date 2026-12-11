import type { TimelineEvent } from "@align/contracts";

import type { ToolCall } from "../data/model.js";

import { hm } from "./vm.js";

/*
 * One `tool` event as a card. The pairing of a call's two halves lives in
 * `transcript.ts`; this file only says how one half reads.
 */

type ToolEvent = Extract<TimelineEvent, { kind: "tool" }>;

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** Strip `/bin/zsh -lc "..."` or `/bin/bash -lc '...'` shell wrappers for concise summaries. */
function unwrapShellCommand(raw: string): string {
  const trimmed = raw.trim();
  const match = /^(?:\/(?:usr\/)?bin\/(?:zsh|bash|sh)|zsh|bash|sh)\s+-(?:l?c)\s+([\s\S]+)$/.exec(
    trimmed,
  );
  if (!match) return trimmed;
  let inner = match[1]!.trim();
  if (
    (inner.startsWith('"') && inner.endsWith('"') && inner.length >= 2) ||
    (inner.startsWith("'") && inner.endsWith("'") && inner.length >= 2)
  ) {
    inner = inner.slice(1, -1).replace(/\\(["'\\])/g, "$1");
  }
  return inner.trim() || trimmed;
}

/** Format an MCP tool name (`align/brief_get`, `mcp__align__brief_get`) cleanly for display. */
export function formatToolName(name: string): string {
  const mcp = /^mcp__([^_]+(?:_[^_]+)*)__(.+)$/.exec(name);
  if (mcp) return `${mcp[1]} · ${mcp[2]}`;
  const slash = /^([a-z0-9_.-]+)\/(.+)$/i.exec(name);
  if (slash) return `${slash[1]} · ${slash[2]}`;
  return name;
}

/** The line a collapsed card shows: the command, the path, or the first meaningful field. */
export function summarize(input: unknown): string {
  if (typeof input === "string") return unwrapShellCommand(input).replace(/\s+/g, " ").trim();
  if (!input || typeof input !== "object") return "";
  const args = input as Record<string, unknown>;
  const command = str(args.command);
  if (command) return unwrapShellCommand(command).replace(/\s+/g, " ").trim();
  const section = str(args.section);
  const text = str(args.text);
  if (section && text) return `${section} · ${text}`.replace(/\s+/g, " ").trim();
  const value =
    str(args.file_path) ??
    str(args.path) ??
    str(args.filePath) ??
    str(args.pattern) ??
    str(args.query) ??
    str(args.url) ??
    str(args.title) ??
    str(args.summary) ??
    str(args.description) ??
    str(args.taskId) ??
    str(args.id) ??
    str(args.name) ??
    section ??
    text ??
    (Array.isArray(args.paths) ? args.paths.filter((p) => typeof p === "string").join(", ") : "");
  return value.replace(/\s+/g, " ").trim();
}

/** The expanded card's input: a command as it is, anything else as pretty JSON. */
export function detail(input: unknown): string {
  if (typeof input === "string") return input;
  if (!input || typeof input !== "object") return String(input ?? "");
  const args = input as Record<string, unknown>;
  const command = str(args.command);
  if (command && Object.keys(args).length <= 2) return command;
  if (Object.keys(args).length === 0) return "";
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return "";
  }
}

export function toolCall(e: ToolEvent): ToolCall {
  return {
    id: e.id,
    name: e.name,
    tool: e.category,
    summary: summarize(e.input),
    input: detail(e.input),
    status: e.status,
    at: hm(e.at),
    ...(e.output === undefined ? {} : { output: e.output }),
    ...(e.durationMs === undefined ? {} : { durationMs: e.durationMs }),
  };
}

/** `1.2s`, `340ms`, `2:05` — how long a call took, as a person reads it. */
export function duration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
