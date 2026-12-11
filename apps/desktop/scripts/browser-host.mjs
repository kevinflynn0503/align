#!/usr/bin/env node
/*
 * Development only: the real Host, in this process, behind a small HTTP + SSE
 * server so the browser build of `@align/ui` (`pnpm --filter @align/ui dev`,
 * then `http://127.0.0.1:5180/?host=http://127.0.0.1:5181`) can show a real
 * repository instead of the mock. Nothing here ships; the desktop app keeps
 * its IPC bridge. State lives in its own directory so a Host the desktop app
 * is running is left alone.
 *
 *   node apps/desktop/scripts/browser-host.mjs [repoRoot] [--port 5181]
 */
import { HostCore, RealHost } from "@align/real-host";
import { MAX_IMPORTED_MATERIAL_BYTES } from "@align/contracts";
import { createServer } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { CALL_METHOD_SET } from "../../../packages/real-host/dist/platform/rpc/protocol.js";
import { homedir } from "node:os";
import { resolve } from "node:path";

const args = process.argv.slice(2);
const portAt = args.indexOf("--port");
const port = portAt >= 0 ? Number(args[portAt + 1]) : Number(process.env.PORT ?? 5181);
const originAt = args.indexOf("--origin");
const ui = new URL(originAt >= 0 ? args[originAt + 1] : "http://127.0.0.1:5180");
if (
  ui.protocol !== "http:" ||
  !["127.0.0.1", "localhost", "[::1]"].includes(ui.hostname) ||
  ui.username ||
  ui.password ||
  ui.pathname !== "/" ||
  ui.search ||
  ui.hash
)
  throw new Error("Development UI origin must be a loopback HTTP origin");
const capability = randomBytes(32).toString("base64url");
const expectedAuth = Buffer.from(`Bearer ${capability}`);
const root = resolve(
  args.find((a, i) => !a.startsWith("--") && !["--port", "--origin"].includes(args[i - 1])) ?? ".",
);
const stateDir = process.env.ALIGN_STATE_DIR ?? resolve(homedir(), ".align-browser-dev");

const core = new HostCore({ stateDir });
const host = new RealHost(core);
await host.openProject(root);

const cors = {
  "Access-Control-Allow-Origin": ui.origin,
  Vary: "Origin",
  "Access-Control-Allow-Headers": "content-type, authorization",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(res, status, body) {
  res.writeHead(status, { ...cors, "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function sse(res) {
  res.writeHead(200, {
    ...cors,
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  res.write(":ok\n\n");
  return (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data ?? null)}\n\n`);
}

async function readBody(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > MAX_IMPORTED_MATERIAL_BYTES * 1.4 + 64 * 1024)
      throw new Error("request body exceeds material import limit");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

const server = createServer(async (req, res) => {
  const address = server.address();
  if (req.headers.host !== `127.0.0.1:${address.port}` || req.headers.origin !== ui.origin) {
    res.writeHead(403);
    return res.end("Development bridge origin is not allowed");
  }
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${address.port}`);
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors);
    return res.end();
  }
  const authorization = Buffer.from(req.headers.authorization ?? "");
  if (authorization.length !== expectedAuth.length || !timingSafeEqual(authorization, expectedAuth))
    return json(res, 401, { error: "Development bridge capability is required" });
  try {
    if (req.method === "POST" && url.pathname === "/call") {
      const { method, args: callArgs = [] } = await readBody(req);
      if (!CALL_METHOD_SET.has(method))
        return json(res, 403, { error: "Host method is not allowed" });
      const fn = host[method];
      if (typeof fn !== "function") return json(res, 404, { error: `no such method: ${method}` });
      const result = await fn.apply(host, callArgs);
      return json(res, 200, { result: result === undefined ? null : result });
    }
    if (req.method === "GET" && url.pathname === "/changes") {
      const send = sse(res);
      const off = host.subscribe((change) => send("change", change));
      req.on("close", off);
      return;
    }
    if (req.method === "GET" && url.pathname === "/stream") {
      const runId = url.searchParams.get("runId") ?? "";
      const send = sse(res);
      const controller = new AbortController();
      req.on("close", () => controller.abort());
      try {
        for await (const event of host.runStream(runId)) {
          if (controller.signal.aborted) return;
          send("event", event);
        }
        send("end", null);
      } catch (error) {
        send("end", error.message);
      }
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/") {
      return json(res, 200, { root, stateDir, methods: Object.keys(Object.getPrototypeOf(host)) });
    }
    json(res, 404, { error: "not found" });
  } catch (error) {
    json(res, 500, { error: error?.message ?? String(error) });
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`browser host: ${root}`);
  console.log(`  state  ${stateDir}`);
  const address = server.address();
  const target = new URL(ui);
  target.searchParams.set("host", `http://127.0.0.1:${address.port}`);
  target.hash = new URLSearchParams({ hostToken: capability }).toString();
  // A short-lived launch capability belongs only in this terminal link, never in project data.
  console.log(`  open   ${target.href}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    server.close();
    host.close().finally(() => process.exit(0));
  });
}
