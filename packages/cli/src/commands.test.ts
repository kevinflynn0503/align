import { COMMANDS, type TimelineEvent } from "@align/contracts";
import { describe, expect, it } from "vitest";

import { buildProgram, renderHuman, renderResult, type Invoke, type Io } from "./commands.js";

/**
 * The subcommand tree is generated, so what is worth asserting is that every
 * descriptor becomes a reachable command and that its arguments arrive in the
 * flat shape the Host's handler expects.
 */

function harness(invoke: Invoke = async () => 0) {
  const lines: string[] = [];
  const errors: string[] = [];
  const io: Io = { out: (l) => lines.push(l), err: (l) => errors.push(l) };
  return { io, lines, errors, program: buildProgram(COMMANDS, invoke, io) };
}

interface Node {
  readonly commands: readonly Node[];
  name(): string;
}

/** Every leaf of the commander tree, as `task get`-style paths. */
function leaves(command: Node, prefix = ""): string[] {
  if (!command.commands.length) return [prefix.trim()];
  return command.commands.flatMap((child) => leaves(child, `${prefix}${child.name()} `));
}

describe("multi-word flags", () => {
  it("are typed with hyphens, and the older camelCase spelling still reaches the same argument", async () => {
    const seen: Record<string, unknown>[] = [];
    const { program } = harness(async (_name, args) => {
      seen.push(args);
      return 0;
    });
    await program.parseAsync(
      ["task", "create", "--title", "t", "--area", "a", "--depends-on", "t-1", "t-2"],
      { from: "user" },
    );
    await program.parseAsync(
      ["board", "read", "--scopeType", "channel", "--scope-id", "core", "--since-seq", "4"],
      { from: "user" },
    );
    expect(seen[0]).toMatchObject({ dependsOn: ["t-1", "t-2"] });
    expect(seen[1]).toEqual({ scopeType: "channel", scopeId: "core", sinceSeq: 4 });
  });
});

describe("the align subcommand tree", () => {
  it("offers exactly the commands in the table", () => {
    const { program } = harness();
    expect(leaves(program).sort()).toEqual(COMMANDS.map((c) => c.name.split(".").join(" ")).sort());
  });

  it("passes positionals and flags to the Host as one flat argument object", async () => {
    const seen: { name: string; args: Record<string, unknown>; json: boolean }[] = [];
    const { program } = harness(async (name, args, json) => {
      seen.push({ name, args, json });
      return 0;
    });
    await program.parseAsync(["task", "send", "t-2", "看一下接口", "--wait"], { from: "user" });
    await program.parseAsync(
      ["--json", "task", "ask", "--question", "用哪个库？", "--option", "a", "--option", "b"],
      {
        from: "user",
      },
    );
    await program.parseAsync(["task", "get"], { from: "user" });
    await program.parseAsync(
      [
        "channel",
        "pin",
        "ch-core",
        "--kind",
        "doc",
        "--title",
        "Interaction Spec",
        "--target",
        ".work/project/interaction.md",
        "--subtitle",
        "Spec",
      ],
      { from: "user" },
    );
    await program.parseAsync(["channel", "unpin", "pin-1"], { from: "user" });
    await program.parseAsync(["--json", "app", "inspect"], { from: "user" });

    expect(seen[0]).toEqual({
      name: "task.send",
      args: { taskId: "t-2", text: "看一下接口", wait: true },
      json: false,
    });
    expect(seen[1]).toEqual({
      name: "task.ask",
      args: { question: "用哪个库？", option: ["a", "b"] },
      json: true,
    });
    expect(seen[2]).toEqual({ name: "task.get", args: {}, json: false });
    expect(seen[3]).toEqual({
      name: "channel.pin",
      args: {
        channelId: "ch-core",
        kind: "doc",
        title: "Interaction Spec",
        target: ".work/project/interaction.md",
        subtitle: "Spec",
      },
      json: false,
    });
    expect(seen[4]).toEqual({ name: "channel.unpin", args: { pinId: "pin-1" }, json: false });
    expect(seen[5]).toEqual({ name: "app.inspect", args: {}, json: true });
  });

  it("reports a missing required argument without calling the Host", async () => {
    const calls: string[] = [];
    const { program, errors } = harness(async (name) => {
      calls.push(name);
      return 0;
    });
    await expect(program.parseAsync(["task", "send", "t-2"], { from: "user" })).rejects.toThrow();
    expect(calls).toEqual([]);
    expect(errors.join("\n")).toContain("text");
  });

  it("parses numeric flags as numbers and rejects non-numeric input", async () => {
    const seen: Record<string, unknown>[] = [];
    const { program } = harness(async (_name, args) => {
      seen.push(args);
      return 0;
    });
    await program.parseAsync(["task", "wait", "t-1", "--since", "5", "--timeout", "30"], {
      from: "user",
    });
    expect(seen[0]).toEqual({ taskId: "t-1", since: 5, timeout: 30 });
    await expect(
      program.parseAsync(["task", "wait", "t-1", "--timeout", "abc"], { from: "user" }),
    ).rejects.toThrow();
  });
});

describe("renderHuman", () => {
  it("prints a compact line per field and names an empty list", () => {
    expect(
      renderHuman({
        ok: true,
        runId: "r-1",
        families: ["task", "area"],
        events: [],
      }),
    ).toBe("ok: true\nrunId: r-1\nfamilies: task, area\nevents: (none)");
  });

  it("indents nested objects instead of dumping JSON", () => {
    expect(renderHuman({ task: { id: "t-1", title: "写文件" } })).toBe(
      "task:\n  id: t-1\n  title: 写文件",
    );
    expect(renderHuman("plain")).toBe("plain");
  });
});

describe("renderResult", () => {
  const at = "2026-09-05T10:11:12.000Z";
  const timeline: TimelineEvent[] = [
    { kind: "turn", at, phase: "started", turnId: "turn-1" },
    { kind: "reasoning", at, text: "先读一下 README" },
    {
      kind: "tool",
      at,
      id: "c1",
      name: "Bash",
      category: "bash",
      input: { command: "pnpm test" },
      status: "running",
    },
    {
      kind: "tool",
      at,
      id: "c1",
      name: "Bash",
      category: "bash",
      input: { command: "pnpm test" },
      status: "error",
      output: "1 failed",
      durationMs: 4200,
    },
    { kind: "diff", at, path: "src/app.ts", additions: 7, deletions: 1 },
    { kind: "usage", at, inputTokens: 340, outputTokens: 52 },
    { kind: "review", at, decision: "rejected", reason: "缺少测试" },
  ];

  it("prints one line per event, collapsing a call onto its result", () => {
    const lines = renderResult({ seq: 7, timeline }).split("\n");
    expect(lines[0]).toBe("seq: 7");
    expect(lines[1]).toBe("timeline:");
    expect(lines.slice(2)).toEqual([
      "  10:11:12 --- turn turn-1",
      "  10:11:12 thinking: 先读一下 README",
      "  10:11:12 Bash: pnpm test [error 4.2s]",
      "  10:11:12 diff: src/app.ts +7 -1",
      "  10:11:12 usage: 340 in, 52 out",
      "  10:11:12 review rejected: 缺少测试",
    ]);
  });

  it("leaves a result without events to the field list", () => {
    expect(renderResult({ ok: true })).toBe("ok: true");
    expect(renderResult({ events: [] })).toBe("events:\n  (none)");
  });
});
