import { COMMANDS } from "@align/contracts";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildProgram, type Io } from "./commands.js";
import { addHostCommands, hostEntry, type HostCommandOptions } from "./host.js";

/**
 * `align host …` from a person's terminal: it answers when nothing is
 * running, sees through a stale host.json, and — once real-host is built —
 * really starts and stops a Host.
 */

let stateDir: string;
const started: number[] = [];

function harness(options: HostCommandOptions) {
  const lines: string[] = [];
  const errors: string[] = [];
  const io: Io = { out: (l) => lines.push(l), err: (l) => errors.push(l) };
  const program = buildProgram(COMMANDS, async () => 0, io);
  addHostCommands(program, io, { stateDir, ...options });
  const run = async (...argv: string[]): Promise<{ code: number; json: unknown }> => {
    lines.length = 0;
    const code = await program
      .parseAsync(["--json", ...argv], { from: "user" })
      .then(() => 0)
      .catch((error: { code?: number }) => error.code ?? 1);
    return { code, json: lines.length ? JSON.parse(lines.at(-1)!) : null };
  };
  return { run, errors };
}

beforeEach(() => {
  stateDir = join(mkdtempSync(join(tmpdir(), "align-cli-host-")), "state");
  mkdirSync(stateDir);
});

afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
  rmSync(join(stateDir, ".."), { recursive: true, force: true });
});

describe("align host", () => {
  it("reports not running when nothing is advertised, and stop is a no-op", async () => {
    const { run } = harness({});
    const status = await run("host", "status");
    expect(status.json).toMatchObject({ running: false });
    expect(status.code).toBe(1);

    const stop = await run("host", "stop");
    expect(stop.json).toMatchObject({ stopped: false });
    expect(stop.code).toBe(0);
  });

  it("treats a host.json whose pid is dead as not running", async () => {
    writeFileSync(
      join(stateDir, "host.json"),
      JSON.stringify({
        pid: 2 ** 30,
        socket: join(stateDir, "host.sock"),
        version: "1.0.0",
        userToken: "t",
        startedAt: new Date().toISOString(),
      }),
    );
    const { run } = harness({});
    expect((await run("host", "status")).json).toMatchObject({ running: false });
    expect((await run("host", "stop")).json).toMatchObject({ stopped: false });
  });

  it("fails start with a hint when the Host entry has not been built", async () => {
    const { run, errors } = harness({ entry: join(stateDir, "missing-main.js") });
    const result = await run("host", "start");
    expect(result.code).toBe(1);
    expect(JSON.parse(errors.at(-1)!)).toMatchObject({ code: "host" });
  });
});

describe.skipIf(!existsSync(hostEntry()))("align host against the built Host", () => {
  it("starts a Host, reports it, reuses it, then stops it", { timeout: 30_000 }, async () => {
    const { run } = harness({ timeoutMs: 15_000 });
    const start = await run("host", "start");
    expect(start.json).toMatchObject({ running: true, started: true });
    const pid = (start.json as { pid: number }).pid;
    started.push(pid);

    const status = await run("host", "status");
    expect(status.code).toBe(0);
    expect(status.json).toMatchObject({ running: true, pid, socket: expect.any(String) });
    expect((status.json as { uptimeSec: number }).uptimeSec).toBeGreaterThanOrEqual(0);

    const again = await run("host", "start");
    expect(again.json).toMatchObject({ started: false, pid });

    const stop = await run("host", "stop");
    expect(stop.json).toMatchObject({ stopped: true, pid });
    expect((await run("host", "status")).json).toMatchObject({ running: false });
  });
});
