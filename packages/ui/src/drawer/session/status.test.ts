import { describe, expect, it } from "vitest";

import type { Event } from "../../data/model.js";

import { deriveRunStatus, elapsed } from "./status.js";

/* The turn-level state of a run, read off its conversation (32 §12.5 `turn`). */

const start: Event = { kind: "divider", mark: "start", text: "" };
const said: Event = { kind: "agent", who: "ada", at: "10:00", text: "开始" };
const bash = (summary: string, running = false): Event => ({
  kind: "tools",
  items: [
    {
      id: "c1",
      name: "Bash",
      tool: "bash",
      summary,
      input: summary,
      status: running ? "running" : "ok",
      at: "10:01",
    },
  ],
});
const ask = (resolved?: string): Event => ({
  kind: "ask",
  id: "i1",
  title: "写到哪里？",
  why: "",
  ...(resolved ? { resolved } : {}),
});

describe("deriveRunStatus", () => {
  it("is thinking after a message and running the last tool after a tool step", () => {
    expect(deriveRunStatus([start, said], { outcome: "running" })).toEqual({ kind: "thinking" });
    expect(deriveRunStatus([start, said, bash("pnpm test", true)], { outcome: "running" })).toEqual(
      { kind: "tool", tool: "bash", detail: "pnpm test" },
    );
    expect(
      deriveRunStatus([start, said, bash("pnpm test", false)], { outcome: "running" }),
    ).toEqual({ kind: "thinking" });
  });

  it("waits on the open question and forgets it once answered", () => {
    const pending = [start, said, ask(), { kind: "divider", mark: "waiting", text: "" } as Event];
    expect(deriveRunStatus(pending, { outcome: "waiting_human" })).toEqual({
      kind: "waiting",
      title: "写到哪里？",
    });
    expect(
      deriveRunStatus([start, said, ask("你的回答：写进 .env"), said], { outcome: "running" }),
    ).toEqual({
      kind: "thinking",
    });
  });

  it("reads a closed run from its record, and a record without a goodbye as interrupted", () => {
    const stopped: Event = { kind: "divider", mark: "stopped", text: "" };
    const failed: Event = { kind: "divider", mark: "failed", text: "" };
    expect(deriveRunStatus([start, said], { outcome: "done" })).toEqual({ kind: "review" });
    expect(deriveRunStatus([start, said, stopped], { outcome: "stopped" })).toEqual({
      kind: "stopped",
    });
    expect(
      deriveRunStatus([start, said, failed], { outcome: "failed", summary: "CLI 退出" }),
    ).toEqual({ kind: "failed", summary: "CLI 退出" });
    expect(deriveRunStatus([], { outcome: "failed", summary: "API key missing" })).toEqual({
      kind: "failed",
      summary: "API key missing",
    });
    expect(deriveRunStatus([start, said], { outcome: "stopped" })).toEqual({ kind: "interrupted" });
    expect(deriveRunStatus([start, said], { outcome: "failed" })).toEqual({ kind: "interrupted" });
  });

  it("only looks at the latest run", () => {
    const older: Event[] = [start, said, ask(), { kind: "divider", mark: "failed", text: "" }];
    expect(deriveRunStatus([...older, start, said], { outcome: "running" })).toEqual({
      kind: "thinking",
    });
    expect(deriveRunStatus([...older, start, said], { outcome: "failed" })).toEqual({
      kind: "interrupted",
    });
  });
});

describe("elapsed", () => {
  it("counts minutes and seconds, then hours", () => {
    const t0 = Date.parse("2026-09-05T10:00:00Z");
    expect(elapsed("2026-09-05T10:00:00Z", t0 + 7_000)).toBe("0:07");
    expect(elapsed("2026-09-05T10:00:00Z", t0 + 754_000)).toBe("12:34");
    expect(elapsed("2026-09-05T10:00:00Z", t0 + 3_725_000)).toBe("1:02:05");
    expect(elapsed("not a date")).toBe("");
  });
});
