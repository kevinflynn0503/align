import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readHostInfo } from "./platform/rpc/socket.js";
import { decideVersionAction, ensureHost, findHost } from "./platform/supervisor/index.js";

/**
 * Finding, starting and version-matching a Host, against a stand-in that does
 * nothing but advertise itself and listen — the supervisor's job stops at the
 * socket.
 */

const FAKE_HOST = `
import { createServer } from "node:net";
import { rmSync, writeFileSync } from "node:fs";
const argv = process.argv;
const stateDir = argv[argv.indexOf("--state-dir") + 1];
const socket = stateDir + "/host.sock";
const server = createServer((s) => s.on("data", () => s.write("{}\\n")));
server.listen(socket, () => {
  writeFileSync(
    stateDir + "/host.json",
    JSON.stringify({
      pid: process.pid,
      socket,
      version: process.env.FAKE_VERSION ?? "1.0.0",
      userToken: "token",
      startedAt: new Date().toISOString(),
    }),
  );
});
const bye = () => {
  rmSync(stateDir + "/host.json", { force: true });
  rmSync(socket, { force: true });
  process.exit(0);
};
process.on("SIGTERM", bye);
process.on("SIGINT", bye);
`;

let dir: string;
let entry: string;
let stateDir: string;
const started: number[] = [];

beforeEach(() => {
  dir = mkdtempSync(join("/tmp", "align-supervisor-"));
  entry = join(dir, "fake-host.mjs");
  stateDir = join(dir, "state");
  writeFileSync(entry, FAKE_HOST);
});

afterEach(() => {
  for (const pid of started.splice(0)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
  rmSync(dir, { recursive: true, force: true });
});

describe("host supervisor", () => {
  it("starts a Host when none is there and reuses the one it finds", async () => {
    expect(await findHost(stateDir)).toEqual({ status: "absent" });

    const info = await ensureHost({ stateDir, entry, timeoutMs: 8000 });
    started.push(info.pid);
    expect(info.socket).toBe(join(stateDir, "host.sock"));
    expect(readHostInfo(stateDir)?.userToken).toBe("token");
    expect(await findHost(stateDir)).toMatchObject({ status: "running" });

    // A second call must not start a second Host.
    const again = await ensureHost({ stateDir, entry, timeoutMs: 8000 });
    expect(again.pid).toBe(info.pid);

    process.kill(info.pid, "SIGTERM");
    const deadline = Date.now() + 4000;
    while (existsSync(join(stateDir, "host.json")) && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 50));
    expect(await findHost(stateDir)).toEqual({ status: "absent" });
  }, 20_000);

  it("treats a host.json whose process is gone as no Host at all", async () => {
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(
      join(stateDir, "host.json"),
      JSON.stringify({
        pid: 2 ** 30,
        socket: join(stateDir, "host.sock"),
        version: "1.0.0",
        userToken: "token",
        startedAt: new Date().toISOString(),
      }),
    );
    expect(await findHost(stateDir)).toEqual({ status: "absent" });
  });

  it("upgrades a Host only when nothing is running", () => {
    expect(decideVersionAction("1.2.0", null, 0)).toBe("not_running");
    expect(decideVersionAction("1.2.0", "1.2.0", 3)).toBe("ok");
    expect(decideVersionAction("1.2.0", "1.1.0", 0)).toBe("restart");
    expect(decideVersionAction("1.2.0", "1.1.0", 1)).toBe("defer");
  });
});
