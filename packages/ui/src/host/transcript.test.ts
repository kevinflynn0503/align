import type { TimelineEvent } from "@align/contracts";
import { describe, expect, it } from "vitest";

import { buildTranscript } from "./transcript.js";

const at = "2026-12-08T10:00:00.000Z";
const say = (text: string): TimelineEvent => ({ kind: "message", at, role: "agent", text });
const think = (text: string): TimelineEvent => ({ kind: "reasoning", at, text });
const tool = (
  id: string,
  status: "running" | "ok" | "error",
  name = "Read",
  input: unknown = { path: `${id}.ts` },
): TimelineEvent => ({
  kind: "tool",
  at,
  id,
  name,
  category: name === "Bash" ? "bash" : "read",
  input,
  status,
  ...(status === "running" ? {} : { output: `out ${id}` }),
});

describe("buildTranscript", () => {
  it("joins adjacent text and thinking fragments without a separator", () => {
    const items = buildTranscript(
      [think("Let me "), think("look."), say("Hel"), say("lo"), tool("a", "ok"), say("Done")],
      { ended: true },
    );
    expect(items.map((i) => ("text" in i ? i.text : i.kind))).toEqual([
      "Let me look.",
      "Hello",
      "tools",
      "Done",
    ]);
  });

  it("pairs a call's start and result by id, the later status winning", () => {
    const items = buildTranscript([tool("a", "running"), say("meanwhile"), tool("a", "ok")], {
      ended: true,
    });
    const tools = items.find((i) => i.kind === "tools");
    expect(tools?.kind === "tools" && tools.calls).toEqual([
      expect.objectContaining({ id: "a", status: "ok", summary: "a.ts", output: "out a" }),
    ]);
  });

  it("folds three or more consecutive same-tool calls, never shell calls", () => {
    const bash = (id: string) => tool(id, "ok", "Bash", { command: `echo ${id}` });
    const items = buildTranscript(
      [tool("a", "ok"), tool("b", "ok"), tool("c", "ok"), bash("d"), bash("e"), bash("f")],
      { ended: true },
    );
    const tools = items.find((i) => i.kind === "tools");
    if (tools?.kind !== "tools") throw new Error("no tool block");
    expect(tools.rows.map((r) => (r.kind === "group" ? r.calls.length : r.call.id))).toEqual([
      3,
      "d",
      "e",
      "f",
    ]);
  });

  it("shows a call the ended run never got back from as stopped", () => {
    const events = [tool("a", "running")];
    const status = (ended: boolean) => {
      const tools = buildTranscript(events, { ended }).find((i) => i.kind === "tools");
      return tools?.kind === "tools" ? tools.calls[0]?.status : undefined;
    };
    expect(status(false)).toBe("running");
    expect(status(true)).toBe("stopped");
  });

  it("shows a runtime error once, even when the Run then fails with the same words", () => {
    const failed = (summary: string): TimelineEvent => ({
      kind: "status",
      at,
      outcome: "failed",
      summary,
    });
    const errors = (events: TimelineEvent[]) =>
      buildTranscript(events, { ended: true }).filter((i) => i.kind === "error");
    const error: TimelineEvent = { kind: "error", at, text: "rate limited" };
    expect(errors([error, failed("rate limited")])).toEqual([
      expect.objectContaining({ text: "rate limited", ended: true }),
    ]);
    expect(errors([error, say("retrying"), failed("gave up")])).toEqual([
      expect.objectContaining({ text: "rate limited", ended: false }),
      expect.objectContaining({ text: "gave up", ended: true }),
    ]);
  });
});
