/** Resolve user environment references at launch; acquire Host ownership before external execution. */
import { spawn } from "node:child_process";
import { endGroup, registerSessionProcess } from "../../runtime/process-group.js";
import { registration } from "./registry.js";

const CAPABILITIES = [
  "ALIGN_MCP_LEASE_URL",
  "ALIGN_MCP_LEASE_TOKEN",
  "ALIGN_BRIDGE_URL",
  "ALIGN_TOKEN",
];
async function main() {
  const worker = process.argv[2] === "--leased";
  const descriptor = process.argv[worker ? 3 : 2] ?? "";
  const registrationValue = registration(JSON.parse(descriptor));
  const server = registrationValue.definition;
  if (server.transport !== "stdio") throw new Error("STDIO launcher requires a command");
  const env = { ...process.env };
  for (const name of Object.keys(env))
    if (CAPABILITIES.includes(name.toUpperCase())) delete env[name];
  for (const [target, source] of Object.entries(server.env)) {
    if (CAPABILITIES.includes(source) || process.env[source] === undefined)
      throw new Error("missing reference");
    env[target] = process.env[source];
  }
  if (worker) {
    if (!process.execve || process.platform === "win32")
      throw new Error("process replacement unavailable");
    const url = process.env.ALIGN_MCP_LEASE_URL,
      token = process.env.ALIGN_MCP_LEASE_TOKEN;
    if (!url || !token) throw new Error("missing Host process lease");
    const endpoint = new URL(url);
    if (endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1")
      throw new Error("invalid Host lease endpoint");
    const response = await fetch(new URL("/process-lease", endpoint), {
      method: "POST",
      headers: { "content-type": "application/json", "x-align-token": token },
      body: JSON.stringify({ pid: process.pid }),
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok || ((await response.json()) as { leased?: boolean }).leased !== true)
      throw new Error("Host refused process lease");
    process.execve(server.command, [server.command, ...server.args], env);
  }
  // Windows retains the native provider Job/non-detached path. POSIX workers
  // replace themselves after the Host ACK, keeping the leased pid/pgid/lstart.
  if (process.platform !== "win32" && !process.execve)
    throw new Error("process replacement unavailable");
  const child =
    process.platform === "win32"
      ? spawn(server.command, [...server.args], {
          env,
          detached: false,
          stdio: ["pipe", "inherit", "ignore"],
        })
      : spawn(process.execPath, [process.argv[1]!, "--leased", descriptor], {
          env: { ...process.env },
          detached: true,
          stdio: ["pipe", "inherit", "ignore"],
        });
  registerSessionProcess(child);
  const parent = process.ppid;
  let stopping = false;
  const stop = async (code: number) => {
    if (stopping) return;
    stopping = true;
    clearInterval(parentWatch);
    process.stdin.unpipe(child.stdin!);
    child.stdin?.end();
    try {
      await endGroup(child, 500);
    } catch {
      code = 1;
    }
    process.exit(code);
  };
  const parentWatch = setInterval(() => {
    if (process.ppid !== parent) {
      void stop(0);
      return;
    }
    try {
      process.kill(parent, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") void stop(0);
    }
  }, 100);
  parentWatch.unref();
  child.on("error", () => {
    void stop(1);
  });
  child.on("exit", (code) => {
    void stop(code ?? 1);
  });
  child.stdin?.on("error", () => {
    void stop(1);
  });
  process.stdin.once("end", () => {
    void stop(0);
  });
  process.stdin.once("error", () => {
    void stop(1);
  });
  process.stdin.pipe(child.stdin!);
  process.on("SIGTERM", () => {
    void stop(0);
  });
  process.on("SIGINT", () => {
    void stop(0);
  });
}
void main().catch(() => process.exit(1));
