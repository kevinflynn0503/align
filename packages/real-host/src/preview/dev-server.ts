import type { ContextResource, PreviewRuntimeStatus } from "@align/contracts";
import { spawn, type ChildProcess } from "node:child_process";
import { readFile, realpath, stat } from "node:fs/promises";
import { createServer as createHttpServer, request as requestHttp, type Server } from "node:http";
import { createServer } from "node:net";
import { isAbsolute, relative, resolve, sep } from "node:path";

import { endGroup, registerSessionProcess } from "../runtime/process-group.js";
import type { ProcessRegistry } from "../runtime/types.js";
import { errorPage, instrumentHtml } from "./page.js";

const MAX_LOG_LINES = 80;
const MAX_LOG_BYTES = 16 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const flag = /^--?[A-Za-z][A-Za-z0-9-]{0,63}$/;
const script = /^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/;

export interface DevServerArtifact {
  readonly origin: string;
  readonly readyAt: string;
  logs(): readonly string[];
  openProxy(
    sessionId: string,
    channel: string,
    validate: () => Promise<{ readonly status: PreviewRuntimeStatus; readonly reason?: string }>,
  ): Promise<string>;
  health(): {
    readonly status: PreviewRuntimeStatus;
    readonly reason?: string;
    readonly logs: readonly string[];
  };
  dispose(): Promise<void>;
}

const PROXY_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

function instrumentDevHtml(html: string, sessionId: string, channel: string): string {
  const prefix = `/preview/${sessionId}/`;
  const rooted = html.replace(
    /\b(src|href|action)=(['"])\/(?!\/)/gi,
    (_match, attribute: string, quote: string) => `${attribute}=${quote}${prefix}`,
  );
  return instrumentHtml(rooted, channel);
}

export interface DevServerOptions {
  readonly processes?: ProcessRegistry;
  readonly spawnProcess?: typeof spawn;
}

class LogTail {
  #lines: string[] = [];
  #partial = "";
  push(prefix: string, chunk: Buffer | string) {
    this.#partial += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    if (Buffer.byteLength(this.#partial) > MAX_LOG_BYTES)
      this.#partial = `${this.#partial.slice(0, 2000)}…${this.#partial.slice(-(MAX_LOG_BYTES - 2001))}`;
    const lines = this.#partial.split(/\r?\n/);
    this.#partial = lines.pop() ?? "";
    for (const line of lines) this.#add(`${prefix}${line}`);
  }
  flush(prefix: string) {
    if (this.#partial) this.#add(`${prefix}${this.#partial}`);
    this.#partial = "";
  }
  #add(line: string) {
    const clean = [...line]
      .filter((character) => {
        const code = character.charCodeAt(0);
        return code === 9 || (code >= 32 && code !== 127);
      })
      .join("")
      .slice(0, 1000);
    if (!clean.trim()) return;
    this.#lines.push(clean);
    while (
      this.#lines.length > MAX_LOG_LINES ||
      Buffer.byteLength(this.#lines.join("\n")) > MAX_LOG_BYTES
    )
      this.#lines.shift();
  }
  read() {
    return Object.freeze([
      ...this.#lines,
      ...(this.#partial ? [this.#partial.slice(0, 1000)] : []),
    ]);
  }
}

const inside = (root: string, path: string) => path === root || path.startsWith(`${root}${sep}`);

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => done());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("无法分配预览服务端口。");
  await new Promise<void>((done) => server.close(() => done()));
  return address.port;
}

function config(resource: ContextResource) {
  const preview = resource.preview;
  if (preview?.kind !== "dev-server") throw new Error("这个来源没有登记开发服务预览。");
  if (
    !preview.cwd ||
    isAbsolute(preview.cwd) ||
    (preview.cwd !== "." &&
      preview.cwd.split(/[\\/]/).some((part) => !part || part === "." || part === "..")) ||
    !script.test(preview.script) ||
    !["pnpm", "npm"].includes(preview.runner) ||
    !preview.readyPath.startsWith("/") ||
    preview.readyPath.startsWith("//") ||
    preview.readyPath.includes("\\") ||
    new URL(preview.readyPath, "http://127.0.0.1").origin !== "http://127.0.0.1" ||
    (preview.timeoutMs !== undefined &&
      (!Number.isSafeInteger(preview.timeoutMs) ||
        preview.timeoutMs < 1000 ||
        preview.timeoutMs > 60_000)) ||
    !flag.test(preview.hostArg) ||
    !flag.test(preview.portArg)
  )
    throw new Error("开发服务预览登记无效。");
  return preview;
}

function minimalEnvironment(host: string, port: number): NodeJS.ProcessEnv {
  const allowed = ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SystemRoot", "ComSpec", "PATHEXT"];
  return Object.fromEntries([
    ...allowed.flatMap((key) => (process.env[key] ? [[key, process.env[key]!]] : [])),
    ["HOST", host],
    ["PORT", String(port)],
    ["NODE_ENV", "development"],
    ["FORCE_COLOR", "0"],
  ]);
}

function processError(child: ChildProcess, tail: LogTail): string | null {
  if (child.exitCode === null && child.signalCode === null) return null;
  const ending = child.signalCode ? `signal ${child.signalCode}` : `exit ${child.exitCode}`;
  const last = tail.read().at(-1);
  return `开发服务已退出（${ending}）${last ? `：${last}` : ""}`;
}

async function proxyServer(
  upstreamOrigin: string,
  sessionId: string,
  channel: string,
  validate: () => Promise<{ readonly status: PreviewRuntimeStatus; readonly reason?: string }>,
): Promise<{ readonly server: Server; readonly url: string }> {
  const prefix = `/preview/${sessionId}/`;
  let origin = "";
  const server = createHttpServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Content-Security-Policy", PROXY_CSP);
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.statusCode = 405;
      return response.end("Method not allowed");
    }
    void validate()
      .then((validation) => {
        if (validation.status !== "ready") {
          response.statusCode = 409;
          response.setHeader("Content-Type", "text/html; charset=utf-8");
          return response.end(
            request.method === "HEAD"
              ? undefined
              : errorPage(validation.reason ?? "Preview source is no longer current", channel),
          );
        }
        const requested = new URL(request.url ?? "/", origin || "http://127.0.0.1");
        let upstreamPath = requested.pathname.startsWith(prefix)
          ? `/${requested.pathname.slice(prefix.length)}`
          : requested.pathname;
        try {
          upstreamPath = decodeURIComponent(upstreamPath);
        } catch {
          response.statusCode = 400;
          return response.end("Invalid preview path");
        }
        if (
          upstreamPath.startsWith("//") ||
          upstreamPath.includes("\\") ||
          upstreamPath.split("/").includes("..")
        ) {
          response.statusCode = 403;
          return response.end("Path is outside the registered dev server");
        }
        const upstream = new URL(`${upstreamPath}${requested.search}`, upstreamOrigin);
        if (upstream.origin !== upstreamOrigin) {
          response.statusCode = 403;
          return response.end("Path leaves the registered dev server");
        }
        const outgoing = requestHttp(
          upstream,
          {
            method: request.method,
            headers: {
              accept: request.headers.accept ?? "*/*",
              "accept-language": request.headers["accept-language"] ?? "",
              "user-agent": request.headers["user-agent"] ?? "Align preview",
            },
          },
          (incoming) => {
            const chunks: Buffer[] = [];
            let size = 0;
            incoming.on("data", (raw: Buffer | string) => {
              const chunk = typeof raw === "string" ? Buffer.from(raw) : raw;
              size += chunk.length;
              if (size > 20 * 1024 * 1024)
                incoming.destroy(new Error("Preview response exceeds 20 MB"));
              else chunks.push(chunk);
            });
            incoming.on("error", () => {
              if (!response.headersSent) {
                response.statusCode = 502;
                response.end("Dev server response failed");
              } else response.destroy();
            });
            incoming.on("end", () => {
              const body = Buffer.concat(chunks);
              const contentType = String(
                incoming.headers["content-type"] ?? "application/octet-stream",
              );
              response.statusCode = incoming.statusCode ?? 502;
              response.setHeader("Content-Type", contentType);
              const location = incoming.headers.location;
              if (location) {
                try {
                  const target = new URL(location, upstream);
                  response.setHeader(
                    "Location",
                    target.origin === upstreamOrigin
                      ? `${prefix}${target.pathname.replace(/^\//, "")}${target.search}`
                      : target.href,
                  );
                } catch {
                  response.setHeader("Location", location);
                }
              }
              if (request.method === "HEAD") response.end();
              else if (/^(?:text\/html|application\/xhtml\+xml)(?:;|$)/i.test(contentType))
                response.end(instrumentDevHtml(body.toString("utf8"), sessionId, channel));
              else response.end(body);
            });
          },
        );
        outgoing.setTimeout(5000, () => outgoing.destroy(new Error("Dev server timed out")));
        outgoing.on("error", () => {
          if (!response.headersSent) {
            response.statusCode = 502;
            response.end(errorPage("Dev server is unavailable", channel));
          } else response.destroy();
        });
        outgoing.end();
      })
      .catch((error) => {
        response.statusCode = 500;
        response.end(errorPage(error instanceof Error ? error.message : String(error), channel));
      });
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => done());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("无法分配预览代理端口。");
  origin = `http://127.0.0.1:${address.port}`;
  return { server, url: `${origin}${prefix}` };
}

/** Starts only the package script named by a registered resource; no shell or UI command input. */
export async function startDevServer(
  workspaceRoot: string,
  resource: ContextResource,
  options: DevServerOptions = {},
  signal?: AbortSignal,
): Promise<DevServerArtifact> {
  const preview = config(resource);
  signal?.throwIfAborted();
  const root = await realpath(workspaceRoot);
  const cwd = await realpath(resolve(root, preview.cwd));
  if (!inside(root, cwd) || !(await stat(cwd)).isDirectory())
    throw new Error("开发服务工作目录不在当前工作区内。");
  const manifestPath = await realpath(resolve(cwd, "package.json"));
  if (
    !inside(cwd, manifestPath) ||
    relative(root, manifestPath).split(sep).join("/") !== resource.path
  )
    throw new Error("开发服务登记必须指向其工作目录的 package.json。");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as { scripts?: unknown };
  const scripts = manifest.scripts && typeof manifest.scripts === "object" ? manifest.scripts : {};
  if (typeof (scripts as Record<string, unknown>)[preview.script] !== "string")
    throw new Error(`package.json 没有登记脚本 ${preview.script}。`);

  const port = await freePort();
  // npm needs `--` before forwarded flags; pnpm forwards arguments after the script directly.
  const args = ["run", preview.script, ...(preview.runner === "npm" ? ["--"] : [])];
  args.push(preview.hostArg, "127.0.0.1", preview.portArg, String(port));
  const child = (options.spawnProcess ?? spawn)(preview.runner, args, {
    cwd,
    env: minimalEnvironment("127.0.0.1", port),
    detached: process.platform !== "win32",
    shell: false,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const tail = new LogTail();
  let spawnError: Error | null = null;
  const currentSpawnError = () => spawnError;
  child.once("error", (error) => {
    spawnError = error;
    tail.push("[stderr] ", `${error.message}\n`);
  });
  child.stdout?.on("data", (chunk) => tail.push("", chunk));
  child.stderr?.on("data", (chunk) => tail.push("[stderr] ", chunk));
  child.stdout?.on("end", () => tail.flush(""));
  child.stderr?.on("end", () => tail.flush("[stderr] "));
  registerSessionProcess(child, {
    runId: `preview:${resource.id}`,
    ...(options.processes ? { processes: options.processes } : {}),
  });

  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    signal?.removeEventListener("abort", aborted);
    await endGroup(child, 2000);
  };
  const aborted = () => void dispose();
  signal?.addEventListener("abort", aborted, { once: true });
  const origin = `http://127.0.0.1:${port}`;
  const ready = new URL(preview.readyPath, origin);
  const deadline = Date.now() + (preview.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  try {
    for (;;) {
      signal?.throwIfAborted();
      const ended = currentSpawnError()?.message ?? processError(child, tail);
      if (ended) throw new Error(ended);
      try {
        const response = await fetch(ready, {
          redirect: "manual",
          signal: AbortSignal.timeout(1000),
        });
        if (response.status >= 200 && response.status < 300) break;
      } catch {
        // Starting services routinely refuse connections until their first successful probe.
      }
      if (Date.now() >= deadline) throw new Error("开发服务启动超时。");
      await new Promise((done) => setTimeout(done, 100));
    }
  } catch (error) {
    await dispose();
    const logs = tail.read();
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}${logs.length ? `\n${logs.join("\n")}` : ""}`,
    );
  }
  const readyAt = new Date().toISOString();
  const proxies = new Set<Server>();
  return {
    origin,
    readyAt,
    logs: () => tail.read(),
    openProxy: async (sessionId, channel, validate) => {
      const proxy = await proxyServer(origin, sessionId, channel, validate);
      proxies.add(proxy.server);
      proxy.server.once("close", () => proxies.delete(proxy.server));
      return proxy.url;
    },
    health: () => {
      const reason = processError(child, tail);
      return reason
        ? { status: "exited", reason, logs: tail.read() }
        : { status: "ready", logs: tail.read() };
    },
    dispose: async () => {
      for (const proxy of proxies) {
        proxy.closeIdleConnections();
        proxy.closeAllConnections();
        await new Promise<void>((done) => proxy.close(() => done()));
      }
      proxies.clear();
      await dispose();
    },
  };
}
