import type { TimelineEvent, ToolCategory } from "@align/contracts";

import type { TaskMessage } from "./protocol.js";

/*
 * The daemon has already turned each CLI's own stream into Multica's task
 * messages (text, thinking, tool_use, tool_result, error), merged text
 * deltas and paired calls by call_id. This is the one place they become
 * Align timeline events.
 */

function category(name: string): ToolCategory {
  if (/^(bash|shell|exec|command|terminal)/i.test(name)) return "bash";
  if (/^(read|view)/i.test(name)) return "read";
  if (/^(write|create)/i.test(name)) return "write";
  if (/^(edit|multiedit|patch|apply_patch)/i.test(name)) return "edit";
  if (/^(grep|glob|search|find)/i.test(name)) return "search";
  if (/^web/i.test(name)) return "web";
  return "other";
}

export class MessageProjector {
  readonly #calls = new Map<string, { name: string; input: unknown; startedMs: number }>();
  /** Fragments the daemon flushed separately; Multica joins adjacent ones (build-timeline.ts). */
  #pending: { kind: "message" | "reasoning"; at: string; text: string } | null = null;
  #text = "";

  /** The agent's text so far this turn. */
  get text(): string {
    return this.#text;
  }

  /** The text or thinking still being joined; call before the turn's end is reported. */
  flush(): TimelineEvent[] {
    const pending = this.#pending;
    this.#pending = null;
    if (!pending?.text) return [];
    return pending.kind === "message"
      ? [{ kind: "message", at: pending.at, role: "agent", text: pending.text }]
      : [{ kind: "reasoning", at: pending.at, text: pending.text }];
  }

  project(message: TaskMessage): TimelineEvent[] {
    const at = message.created_at ?? new Date().toISOString();
    if (message.type === "text" || message.type === "thinking") {
      const kind = message.type === "text" ? "message" : "reasoning";
      const text = message.content ?? "";
      if (kind === "message")
        this.#text += this.#text && this.#pending?.kind !== "message" ? `\n\n${text}` : text;
      if (this.#pending?.kind === kind) {
        this.#pending.text += text;
        return [];
      }
      const done = this.flush();
      this.#pending = { kind, at, text };
      return done;
    }
    return [...this.flush(), ...this.#other(message, at)];
  }

  #other(message: TaskMessage, at: string): TimelineEvent[] {
    switch (message.type) {
      case "tool_use": {
        const id = message.call_id ?? `call-${message.seq}`;
        const name = message.tool ?? "tool";
        this.#calls.set(id, { name, input: message.input ?? {}, startedMs: Date.parse(at) });
        return [
          {
            kind: "tool",
            at,
            id,
            name,
            category: category(name),
            input: message.input ?? {},
            status: "running",
          },
        ];
      }
      case "tool_result": {
        const id = message.call_id ?? `call-${message.seq}`;
        const open = this.#calls.get(id);
        this.#calls.delete(id);
        const name = open?.name ?? message.tool ?? "tool";
        const ended = Date.parse(at);
        return [
          {
            kind: "tool",
            at,
            id,
            name,
            category: category(name),
            input: open?.input ?? message.input ?? {},
            ...(message.output !== undefined ? { output: message.output } : {}),
            ...(message.output_truncated ? { outputTruncated: true } : {}),
            status: "ok",
            ...(open && Number.isFinite(ended - open.startedMs)
              ? { durationMs: Math.max(0, ended - open.startedMs) }
              : {}),
          },
        ];
      }
      case "error":
        return message.content ? [{ kind: "error", at, text: message.content }] : [];
      default:
        return [];
    }
  }
}
