import type { TimelineEvent } from "@align/contracts";

/**
 * A task's timeline as text, for `align task get --timeline` and the events a
 * `task wait` comes back with (docs/product/32 §10.4). One line per event, so
 * an agent reading its own history — or a person in a terminal — sees the shape
 * of the run rather than a JSON dump. `--json` still prints the events whole.
 */

/** How much of a line of prose or of a tool's summary a line keeps. */
const WIDTH = 120;

const clock = (at: string) => (at.length >= 19 ? at.slice(11, 19) : at);

const oneLine = (text: string, width = WIDTH) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > width ? `${flat.slice(0, width)}…` : flat;
};

const took = (ms: number | undefined) =>
  ms === undefined ? "" : ms < 1000 ? ` ${Math.round(ms)}ms` : ` ${(ms / 1000).toFixed(1)}s`;

/** The one telling field of a tool's input, or the whole of it when it is short. */
function summarize(input: unknown): string {
  if (typeof input === "string") return oneLine(input);
  if (!input || typeof input !== "object") return "";
  const args = input as Record<string, unknown>;
  for (const key of ["command", "file_path", "path", "filePath", "pattern", "query", "url"]) {
    const value = args[key];
    if (typeof value === "string" && value) return oneLine(value);
  }
  if (Array.isArray(args.paths))
    return oneLine(args.paths.filter((p) => typeof p === "string").join(", "));
  return oneLine(JSON.stringify(args));
}

const WHO: Record<string, string> = { agent: "agent", human: "you", system: "host" };

export function renderEvent(event: TimelineEvent): string | null {
  const at = clock(event.at);
  switch (event.kind) {
    case "message":
      return `${at} ${WHO[event.role] ?? event.role}: ${oneLine(event.text)}`;
    case "reasoning":
      return `${at} thinking: ${oneLine(event.text, 80)}`;
    // A call is announced and then closed under one id; the closing half is
    // the one that knows how it went, so it is the one that gets a line.
    case "tool":
      return event.status === "running"
        ? null
        : `${at} ${event.name}: ${summarize(event.input)} [${event.status}${took(event.durationMs)}]`;
    case "diff":
      return `${at} diff: ${event.path} +${event.additions} -${event.deletions}`;
    case "file":
      return `${at} ${WHO[event.role] ?? event.role} file: ${event.name} (${event.path})`;
    case "turn":
      return event.phase === "started"
        ? `${at} --- turn ${event.turnId}`
        : `${at} --- turn ${event.turnId} ${event.stopReason ?? "stopped"}`;
    case "progress":
      return `${at} · ${oneLine(event.text)}`;
    case "error":
      return `${at} error: ${oneLine(event.text)}`;
    case "inbox":
      return `${at} asks: ${oneLine(event.item.title)}`;
    case "inbox_resolved":
      return `${at} answered: ${oneLine(event.answer)}`;
    case "status":
      return `${at} run ${event.outcome}${event.summary ? `: ${oneLine(event.summary)}` : ""}`;
    case "review":
      return `${at} review ${event.decision}${event.reason ? `: ${oneLine(event.reason)}` : ""}`;
    case "usage":
      return `${at} usage: ${event.inputTokens} in, ${event.outputTokens} out${
        event.costUsd === undefined ? "" : `, $${event.costUsd}`
      }`;
  }
}

export function renderTimeline(events: readonly TimelineEvent[]): string {
  const lines = events.map(renderEvent).filter((line): line is string => line !== null);
  return lines.length ? lines.map((line) => `  ${line}`).join("\n") : "  (none)";
}
