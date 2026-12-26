import { spawn, type ChildProcess } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { CATALOG, overrideVariable } from "../runtime/catalog.js";
import type { LocalInventory } from "../runtime/types.js";
import {
  type Attachment,
  attachmentResponse,
  AttachmentStore,
  contentTypeOf,
  MAX_ATTACHMENT_BYTES,
  parseMultipart,
  safeFileName,
} from "./attachments.js";
import type { DaemonTask, TaskMessage } from "./protocol.js";

/*
 * The agent runtime (`align-runtime`: Multica's daemon built with Align's
 * patch set, third_party/multica/PATCHES.md) runs the local CLIs: it finds
 * them, prepares their environment, skills, MCP and instructions, watches them
 * and reports what they do. It expects a server; this hub is that server for
 * one Host, implementing only the endpoints the daemon and the attachment
 * commands call (contract: .work/project/kernel-audit.md §7). It owns no
 * Align state: a task lives here only while the daemon runs it.
 */

export interface TaskHandlers {
  /** The daemon started the CLI for this task. */
  onStart?(): void;
  onMessages(messages: readonly TaskMessage[]): void;
  onSession(sessionId: string, workDir: string): void;
  onUsage(usage: unknown): void;
  /** Exactly one of these ends a task. */
  onComplete(result: {
    output: string;
    sessionId?: string;
    workDir?: string;
    branch?: string;
  }): void;
  onFail(result: { error: string; sessionId?: string; workDir?: string }): void;
  onCancelled(): void;
  /** Text the daemon could not inject (the turn had ended); the caller sends it as the next turn. */
  onUndelivered(text: string): void;
  /** The agent uploaded a file (`attachment upload`); the caller stores it and says where. */
  onFile?(file: {
    readonly name: string;
    readonly contentType: string;
    readonly bytes: Buffer;
  }): Promise<{ readonly path: string }>;
}

export interface RegisteredRuntime {
  readonly id: string;
  /** The runtime's provider id: claude, codex, opencode, hermes, … */
  readonly provider: string;
  readonly version: string;
  models: readonly DaemonModel[];
}

export interface DaemonModel {
  readonly id: string;
  readonly label?: string;
  readonly default?: boolean;
  readonly thinking?: {
    /** Multica's ThinkingLevel (pkg/agent/models.go): the CLI's own effort word is `value`. */
    readonly supported_levels?: readonly {
      readonly value: string;
      readonly label?: string;
      readonly description?: string;
    }[];
    readonly default_level?: string;
  };
  readonly service_tiers?: readonly { readonly id: string; readonly name?: string }[];
}

interface Entry {
  task: DaemonTask;
  status: "queued" | "running" | "cancelled" | "completed" | "failed";
  handlers: TaskHandlers;
  supplements: { id: string; text: string }[];
  claimed: Map<string, string>;
}

/** How many times an empty or failed model list is asked for again (after 1 s, 2 s, 4 s). */
const MODEL_RETRIES = 3;

/** How long a cancelled task may wait for the daemon to acknowledge before it is ended here. */
const CANCEL_GRACE_MS = 90_000;

const WORKSPACE = "00000000-0000-4000-8000-000000000001";

/** Runs the daemon and stops it as soon as the Host that started it is gone. */
const LEASH = `
const { spawn } = require("node:child_process");
delete process.env.ELECTRON_RUN_AS_NODE;
const [bin, ...args] = process.argv.slice(1);
const child = spawn(bin, args, { stdio: ["ignore", "inherit", "inherit"] });
const stop = () => { if (child.exitCode === null) child.kill("SIGTERM"); };
process.stdin.on("end", stop);
process.stdin.on("error", stop);
process.stdin.resume();
process.on("SIGTERM", stop);
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
`;

export interface DaemonHubOptions {
  readonly stateDir: string;
  /** The `align-runtime` executable; resolved by the desktop app or ALIGN_RUNTIME_BIN. */
  readonly binary?: string;
  readonly log?: (line: string) => void;
}

export function runtimeBinary(explicit?: string): string {
  const configured = explicit ?? process.env.ALIGN_RUNTIME_BIN?.trim();
  if (configured) return configured;
  const staged = join(
    import.meta.dirname,
    "../../../../apps/desktop/out/align-runtime/bin/align-runtime",
  );
  return existsSync(staged) ? staged : "align-runtime";
}

/** Upstream's product name never reaches a log line or an error the person reads. */
export function scrubRuntimeText(text: string): string {
  return text.replace(/\bMultica\b/g, "Align").replace(/\bmultica\b/g, "align-runtime");
}

/**
 * The daemon's own profile in the runtime home; one Host per state dir. The
 * runtime derives its health port from the profile name and refuses to start
 * when a daemon of the same name already answers there, so the name carries the
 * runtime home: two Hosts on different state dirs (a person's app and a test
 * run) never take each other for "already running".
 */
const profileFor = (home: string): string =>
  `host-${createHash("sha256").update(home).digest("hex").slice(0, 10)}`;

export class DaemonHub {
  readonly #options: DaemonHubOptions;
  readonly #token = randomBytes(24).toString("hex");
  readonly #tasks = new Map<string, Entry>();
  readonly #runtimes = new Map<string, RegisteredRuntime>();
  readonly #registered = new Set<() => void>();
  #pendingModelList = new Set<string>();
  readonly #modelsReported = new Set<string>();
  /** Empty or failed model-list probes so far, by runtime id. */
  readonly #modelAttempts = new Map<string, number>();
  /** Local skill / MCP inventory requests, by runtime id, answered through the heartbeat. */
  readonly #inventories = new Map<
    string,
    { id: string; sent: boolean; done: (result: LocalInventory | null) => void }[]
  >();
  #server: Server | null = null;
  #daemon: ChildProcess | null = null;
  #daemonId: string | null = null;
  #url = "";
  #starting: Promise<void> | null = null;
  #restarts = 0;
  #closed = false;
  readonly #attachments: AttachmentStore;

  constructor(options: DaemonHubOptions) {
    this.#options = options;
    this.#attachments = new AttachmentStore(join(this.#home(), "attachments"));
  }

  /** ALIGN_RUNTIME_HOME: the daemon's profiles, config, pid and logs, never in ~. */
  #home(): string {
    return join(this.#options.stateDir, "runtime");
  }

  /**
   * A file the person attached, for the conversation `chat`: the agent fetches
   * it with `attachment download <id>`. Returns the task's attachment entry.
   */
  async attach(
    chat: string,
    file: { readonly path: string; readonly name?: string; readonly contentType?: string },
  ): Promise<{ id: string; filename: string; content_type: string }> {
    const item = await this.#attachments.add(chat, file);
    return { id: item.id, filename: item.filename, content_type: item.contentType };
  }

  /** Starts the server and the daemon once; later calls wait for the same start. */
  start(): Promise<void> {
    this.#starting ??= this.#start();
    return this.#starting;
  }

  /** The CLIs the daemon found, once it has registered. */
  async runtimes(timeoutMs = 20_000): Promise<readonly RegisteredRuntime[]> {
    await this.start();
    if (this.#runtimes.size) return [...this.#runtimes.values()];
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.#registered.delete(done);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      this.#registered.add(done);
    });
    return [...this.#runtimes.values()];
  }

  /** The CLI behind `provider` once the daemon has reported its models (or `timeoutMs` passed). */
  async withModels(provider: string, timeoutMs = 15_000): Promise<RegisteredRuntime | undefined> {
    await this.runtimes(timeoutMs);
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const runtime = this.runtime(provider);
      if (!runtime || this.#modelsReported.has(runtime.id) || Date.now() >= deadline)
        return runtime;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  runtime(provider: string): RegisteredRuntime | undefined {
    return [...this.#runtimes.values()].find((r) => r.provider === provider);
  }

  /** Where the daemon and the agents' attachment commands reach this hub, once started. */
  get url(): string {
    return this.#url;
  }

  get daemonId(): string | null {
    return this.#daemonId;
  }

  /** Queues a task; the daemon claims it within its poll interval. */
  enqueue(task: Omit<DaemonTask, "workspace_id" | "auth_token">, handlers: TaskHandlers): string {
    const full: DaemonTask = {
      ...task,
      workspace_id: WORKSPACE,
      auth_token: `mat_${randomBytes(16).toString("hex")}`,
    };
    this.#tasks.set(full.id, {
      task: full,
      status: "queued",
      handlers,
      supplements: [],
      claimed: new Map(),
    });
    return full.id;
  }

  /** The daemon notices within 5 s and stops the CLI. */
  cancel(taskId: string): void {
    const entry = this.#tasks.get(taskId);
    if (!entry) return;
    if (entry.status === "queued") {
      this.#tasks.delete(taskId);
      entry.handlers.onCancelled();
      return;
    }
    if (entry.status === "running") {
      entry.status = "cancelled";
      // The daemon acknowledges within seconds; a daemon that never does must not
      // leave the turn live for ever.
      const timer = setTimeout(() => {
        if (this.#tasks.get(taskId) !== entry) return;
        this.#tasks.delete(taskId);
        entry.handlers.onCancelled();
      }, CANCEL_GRACE_MS);
      timer.unref?.();
    }
  }

  /** Text for a running task; the daemon injects it into the current turn. */
  supplement(taskId: string, text: string): boolean {
    const entry = this.#tasks.get(taskId);
    if (!entry || (entry.status !== "running" && entry.status !== "queued")) return false;
    entry.supplements.push({ id: randomUUID(), text });
    return true;
  }

  /**
   * What the CLI behind `provider` finds on this machine by itself: its own
   * skills and MCP servers (the daemon's local-skills request). `null` when the
   * CLI is not there or the daemon did not answer in time.
   */
  async inventory(provider: string, timeoutMs = 20_000): Promise<LocalInventory | null> {
    await this.runtimes(timeoutMs);
    const runtime = this.runtime(provider);
    if (!runtime) return null;
    return new Promise<LocalInventory | null>((resolve) => {
      const request = {
        id: randomUUID(),
        sent: false,
        done: (result: LocalInventory | null) => {
          clearTimeout(timer);
          const queue = this.#inventories.get(runtime.id) ?? [];
          this.#inventories.set(
            runtime.id,
            queue.filter((item) => item !== request),
          );
          resolve(result);
        },
      };
      const timer = setTimeout(() => request.done(null), timeoutMs);
      this.#inventories.set(runtime.id, [...(this.#inventories.get(runtime.id) ?? []), request]);
    });
  }

  /** Starts the daemon again, e.g. after a CLI's path changed; running tasks are cut off. */
  async restart(): Promise<void> {
    if (!this.#starting) return;
    await this.#starting;
    const daemon = this.#daemon;
    this.#daemon = null;
    this.#runtimes.clear();
    for (const [id, entry] of this.#tasks)
      if (entry.status !== "queued") {
        this.#tasks.delete(id);
        entry.handlers.onFail({ error: "The CLI settings changed; the task was stopped." });
      }
    if (daemon && daemon.exitCode === null) {
      daemon.kill("SIGTERM");
      await new Promise<void>((resolve) => daemon.once("exit", () => resolve()));
    }
    if (!this.#closed) await this.#spawn();
  }

  async close(): Promise<void> {
    this.#closed = true;
    const daemon = this.#daemon;
    this.#daemon = null;
    if (daemon && daemon.exitCode === null) {
      daemon.kill("SIGTERM");
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          daemon.kill("SIGKILL");
          resolve();
        }, 35_000);
        daemon.once("exit", () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    await new Promise<void>((resolve) =>
      this.#server ? this.#server.close(() => resolve()) : resolve(),
    );
    await rm(join(this.#home(), "profiles", profileFor(this.#home())), {
      recursive: true,
      force: true,
    }).catch(() => undefined);
    await this.#attachments.clear();
    for (const [id, entry] of this.#tasks) {
      this.#tasks.delete(id);
      entry.handlers.onFail({ error: "Host stopped" });
    }
  }

  async #start(): Promise<void> {
    this.#server = createServer((req, res) => {
      // A handler that throws must answer 500, not become an unhandled rejection
      // that takes the Host down with it.
      this.#handle(req, res).catch((error: unknown) => {
        this.#options.log?.(`[runtime] request failed: ${String(error)}`);
        if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
        if (!res.writableEnded) res.end(JSON.stringify({ error: "internal error" }));
      });
    });
    await new Promise<void>((resolve) => this.#server!.listen(0, "127.0.0.1", resolve));
    this.#url = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    await this.#spawn();
  }

  async #spawn(): Promise<void> {
    if (this.#closed || this.#daemon) return;
    const home = this.#home();
    const dir = join(home, "profiles", profileFor(home));
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, "config.json"),
      JSON.stringify({ server_url: this.#url, token: this.#token }),
      { mode: 0o600 },
    );
    const env: NodeJS.ProcessEnv = { ...process.env };
    // The daemon refuses to start from inside one of its own tasks, and only
    // the Host decides its configuration.
    for (const key of Object.keys(env))
      if (key.startsWith("ALIGN_RUNTIME_") || key.startsWith("MULTICA_")) delete env[key];
    Object.assign(env, {
      ALIGN_RUNTIME_HOME: home,
      ALIGN_RUNTIME_EMBEDDED: "1",
      ALIGN_RUNTIME_GC_ENABLED: "false",
    });
    // A CLI path set for Align (ALIGN_CODEX_BIN, …) is the daemon's ALIGN_RUNTIME_CODEX_PATH.
    for (const { key, provider } of CATALOG) {
      const value = process.env[overrideVariable(key)]?.trim();
      if (value) env[`ALIGN_RUNTIME_${provider.toUpperCase().replaceAll("-", "_")}_PATH`] = value;
    }
    // The daemon runs under a leash: when the Host goes away for any reason
    // (even SIGKILL) the leash's stdin closes and it stops the daemon.
    const child = spawn(
      process.execPath,
      [
        "-e",
        LEASH,
        runtimeBinary(this.#options.binary),
        "daemon",
        "start",
        "--foreground",
        "--profile",
        profileFor(home),
        "--server-url",
        this.#url,
        "--poll-interval",
        "1s",
        "--heartbeat-interval",
        "2s",
        "--no-auto-update",
        "--no-auto-reload",
        "--workspaces-root",
        join(this.#options.stateDir, "agent-workspaces"),
      ],
      // From its own home, not wherever the app was started: the runtime refuses to start below
      // a task marker, and a repository an Agent worked in place carries one.
      { cwd: home, env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["pipe", "pipe", "pipe"] },
    );
    this.#daemon = child;
    const log = (chunk: Buffer) =>
      this.#options.log?.(`[runtime] ${scrubRuntimeText(chunk.toString().trimEnd())}`);
    child.stdout?.on("data", log);
    child.stderr?.on("data", log);
    // A runtime that cannot start at all (its binary moved, e.g. while the app is being
    // replaced) is reported like an exit, never thrown: Node raises an unhandled 'error' otherwise.
    child.once("error", (error) => {
      this.#options.log?.(`[runtime] could not start: ${error.message}`);
      if (child.exitCode === null) child.emit("exit", null);
    });
    child.once("exit", (code) => {
      // Anyone waiting for the CLI list gets what is known now (often: none found).
      for (const done of [...this.#registered]) done();
      if (this.#daemon !== child || this.#closed) return;
      this.#daemon = null;
      // The CLIs it was running went with it, and no report for them will come.
      for (const [id, entry] of this.#tasks)
        if (entry.status !== "queued") {
          this.#tasks.delete(id);
          entry.handlers.onFail({ error: "The agent runtime stopped unexpectedly." });
        }
      // It exits on its own when it finds no CLI at all; back off instead of spinning.
      this.#restarts = Math.min(this.#restarts + 1, 6);
      const delay = 1_000 * 2 ** (this.#restarts - 1);
      this.#options.log?.(`[runtime] exited (${code}); restarting in ${delay / 1000}s`);
      setTimeout(() => void (this.#closed ? undefined : this.#spawn()), delay).unref?.();
    });
  }

  async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reply = (code: number, body: unknown = {}) => {
      if (res.headersSent) return;
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const path = (req.url ?? "").split("?")[0]!;
    if (path === "/api/upload-file" || path.startsWith("/api/attachments/"))
      return this.#attachment(req, res, path, reply);
    if (req.headers.authorization !== `Bearer ${this.#token}`)
      return reply(401, { error: "unauthorized" });
    const rawBody = await readBody(req, 16 * 1024 * 1024);
    if (!rawBody) return reply(413, { error: "request too large" });
    const raw = rawBody.toString("utf8");
    let body: Record<string, unknown> = {};
    if (raw && req.headers["content-type"]?.includes("json")) {
      try {
        body = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        return reply(400, { error: "invalid json" });
      }
    }
    if (!path.startsWith("/api/daemon/"))
      return reply(404, { error: "This command is not available in Align." });
    const route = path.slice("/api/daemon/".length);

    if (route === "workspaces") return reply(200, [{ id: WORKSPACE, name: "Align" }]);
    if (route === "register") return reply(200, this.#register(body));
    if (route === "heartbeat") {
      // The batch form (protocol.DaemonHeartbeatBatchRequest): one ack per distinct runtime, in
      // request order. No next_heartbeat_ms: the daemon would raise it to at least 15 s, and the
      // Host's model-list and inventory requests ride on these acks every 2 s.
      if (Array.isArray(body.runtime_ids))
        return reply(200, {
          status: "ok",
          runtimes: [...new Set(body.runtime_ids.map(String))].map((id) => this.#ack(id)),
        });
      const ack = this.#ack(String(body.runtime_id ?? ""));
      return ack.runtime_gone ? reply(404, { error: "runtime not found" }) : reply(200, ack);
    }
    if (route === "tasks/claim") return reply(200, { tasks: this.#claim(body) });

    let m = route.match(/^runtimes\/([^/]+)\/models\/[^/]+\/result$/);
    if (m) {
      const runtime = [...this.#runtimes.values()].find((r) => r.id === m![1]);
      if (runtime) this.#modelList(runtime, body);
      return reply(200);
    }
    m = route.match(/^runtimes\/([^/]+)\/local-skills\/([^/]+)\/result$/);
    if (m) {
      const request = this.#inventories.get(m[1]!)?.find((item) => item.id === m![2]);
      request?.done(
        body.status === "completed"
          ? {
              skills: Array.isArray(body.skills) ? (body.skills as LocalInventory["skills"]) : [],
              supported: body.supported === true,
              mcpServers: Array.isArray(body.mcp_servers)
                ? (body.mcp_servers as LocalInventory["mcpServers"])
                : [],
              mcpSupported: body.mcp_supported === true,
            }
          : null,
      );
      return reply(200);
    }
    m = route.match(/^tasks\/([^/]+)\/(.+)$/);
    if (m) return this.#task(m[1]!, m[2]!, body, reply);
    if (route.startsWith("runtimes/") && route.endsWith("/environment-commands/claim"))
      return reply(200, { commands: [] });
    return reply(200);
  }

  /**
   * The attachment commands an agent runs inside a task, authenticated by that
   * task's own token: `attachment download <id>` (metadata, then the bytes)
   * for files of its conversation, `attachment upload <file>` for a file it
   * hands the person.
   */
  async #attachment(
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
    reply: (code: number, body?: unknown) => void,
  ): Promise<void> {
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    const entry = bearer
      ? [...this.#tasks.values()].find(
          (e) => e.status === "running" && e.task.auth_token === bearer,
        )
      : undefined;
    if (!entry) {
      req.resume();
      return reply(401, { error: "unauthorized" });
    }
    const download = path.match(/^\/api\/attachments\/([^/]+)(\/content)?$/);
    if (download && req.method === "GET") {
      const item = this.#attachments.get(download[1]!);
      if (!item || item.chat !== entry.task.chat_session_id)
        return reply(404, { error: "attachment not found" });
      if (!download[2]) return reply(200, attachmentResponse(item));
      res.writeHead(200, { "content-type": item.contentType, "content-length": item.size });
      createReadStream(item.path)
        .on("error", () => res.destroy())
        .pipe(res);
      return;
    }
    if (path !== "/api/upload-file" || req.method !== "POST")
      return reply(404, { error: "not found" });
    const raw = await readBody(req, MAX_ATTACHMENT_BYTES + 1024 * 1024);
    if (!raw) return reply(413, { error: "file too large" });
    const parts = parseMultipart(raw, String(req.headers["content-type"] ?? ""));
    const file = parts.find((part) => part.name === "file" && part.filename !== undefined);
    const taskId = parts.find((part) => part.name === "task_id")?.data.toString("utf8");
    if (!file) return reply(400, { error: "missing file" });
    if (taskId && taskId !== entry.task.id) return reply(403, { error: "not this task" });
    if (!entry.handlers.onFile) return reply(501, { error: "uploads are not accepted here" });
    const name = safeFileName(file.filename!);
    const contentType = contentTypeOf(name);
    try {
      const stored = await entry.handlers.onFile({ name, contentType, bytes: file.data });
      const item: Attachment = this.#attachments.remember({
        chat: entry.task.chat_session_id,
        filename: name,
        contentType,
        path: stored.path,
        size: file.data.length,
      });
      return reply(200, attachmentResponse(item));
    } catch (error) {
      return reply(500, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  /** One runtime's heartbeat answer: the work waiting for it, or runtime_gone so the daemon re-registers. */
  #ack(runtimeId: string): Record<string, unknown> {
    if (![...this.#runtimes.values()].some((r) => r.id === runtimeId))
      return { runtime_id: runtimeId, status: "runtime_gone", runtime_gone: true };
    const ask = this.#pendingModelList.has(runtimeId);
    this.#pendingModelList.delete(runtimeId);
    const inventory = this.#inventories.get(runtimeId)?.find((request) => !request.sent);
    if (inventory) inventory.sent = true;
    return {
      runtime_id: runtimeId,
      status: "ok",
      ...(ask ? { pending_model_list: { id: runtimeId } } : {}),
      ...(inventory ? { pending_local_skills: { id: inventory.id } } : {}),
    };
  }

  /**
   * A model-list result. An empty or failed probe (seen once for Kiro right after start) is asked
   * again a few times with backoff instead of becoming the runtime's catalog; a CLI that reports it
   * has no model selection, or one that stays empty, is settled with what is known.
   */
  #modelList(runtime: RegisteredRuntime, body: Record<string, unknown>): void {
    const models = Array.isArray(body.models) ? (body.models as DaemonModel[]) : [];
    const completed = body.status === "completed";
    if (completed && models.length) runtime.models = models;
    const attempt = (this.#modelAttempts.get(runtime.id) ?? 0) + 1;
    if ((completed && (models.length || body.supported === false)) || attempt > MODEL_RETRIES) {
      this.#modelAttempts.delete(runtime.id);
      this.#modelsReported.add(runtime.id);
      return;
    }
    this.#modelAttempts.set(runtime.id, attempt);
    this.#options.log?.(
      `[runtime] ${runtime.provider} reported no models (${scrubRuntimeText(String(body.error ?? body.status ?? ""))}); asking again`,
    );
    setTimeout(
      () => {
        if (this.#runtimes.get(runtime.provider)?.id === runtime.id)
          this.#pendingModelList.add(runtime.id);
      },
      1_000 * 2 ** (attempt - 1),
    ).unref?.();
  }

  #register(body: Record<string, unknown>) {
    this.#daemonId = String(body.daemon_id ?? "") || this.#daemonId;
    const reported = Array.isArray(body.runtimes)
      ? (body.runtimes as Record<string, unknown>[])
      : [];
    const runtimes = reported.map((r) => {
      const provider = String(r.type ?? "");
      const existing = this.#runtimes.get(provider);
      const entry: RegisteredRuntime = {
        id: existing?.id ?? randomUUID(),
        provider,
        version: String(r.version ?? ""),
        models: existing?.models ?? [],
      };
      this.#runtimes.set(provider, entry);
      this.#modelAttempts.delete(entry.id);
      this.#pendingModelList.add(entry.id);
      return { id: entry.id, name: String(r.name ?? provider), provider, status: "online" };
    });
    this.#restarts = 0;
    for (const done of [...this.#registered]) done();
    // No Co-authored-by trailer in the person's commits.
    return {
      runtimes,
      repos: [],
      repos_version: "",
      settings: { co_authored_by_enabled: false },
    };
  }

  #claim(body: Record<string, unknown>): DaemonTask[] {
    const ids = new Set(Array.isArray(body.runtime_ids) ? body.runtime_ids.map(String) : []);
    const max = Number(body.max_tasks) || 1;
    const out: DaemonTask[] = [];
    for (const entry of this.#tasks.values()) {
      if (out.length >= max) break;
      if (entry.status !== "queued" || !ids.has(entry.task.runtime_id)) continue;
      entry.status = "running";
      out.push(this.#bind(entry.task));
    }
    return out;
  }

  /** The daemon only uses a local directory bound to its own id. */
  #bind(task: DaemonTask): DaemonTask {
    return {
      ...task,
      project_resources: (task.project_resources ?? []).map((resource) => ({
        ...resource,
        resource_ref: { ...resource.resource_ref, daemon_id: this.#daemonId ?? "" },
      })),
    };
  }

  #task(
    id: string,
    op: string,
    body: Record<string, unknown>,
    reply: (code: number, body?: unknown) => void,
  ): void {
    const entry = this.#tasks.get(id);
    // Terminal reports are replayed after a daemon restart; an unknown task is simply done.
    if (!entry)
      return op === "status"
        ? reply(404, { error: "task not found" })
        : reply(200, op === "process-cleanup-confirmed" ? { confirmed: false } : {});
    const s = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : undefined);
    switch (op) {
      case "status":
        return reply(200, { status: entry.status });
      case "start":
        entry.handlers.onStart?.();
        return reply(200, { supplement_capability: "task-supplement-v1" });
      case "messages":
        if (Array.isArray(body.messages)) entry.handlers.onMessages(body.messages as TaskMessage[]);
        return reply(200);
      case "session":
        if (s("session_id")) entry.handlers.onSession(s("session_id")!, s("work_dir") ?? "");
        return reply(200);
      case "usage":
        entry.handlers.onUsage(body);
        return reply(200);
      case "complete":
        this.#tasks.delete(id);
        giveBack(entry);
        entry.handlers.onComplete({
          output: s("output") ?? "",
          ...(s("session_id") ? { sessionId: s("session_id")! } : {}),
          ...(s("work_dir") ? { workDir: s("work_dir")! } : {}),
          ...(s("branch_name") ? { branch: s("branch_name")! } : {}),
        });
        return reply(200);
      case "fail":
        this.#tasks.delete(id);
        giveBack(entry);
        entry.handlers.onFail({
          error: scrubRuntimeText(s("error") ?? "failed"),
          ...(s("session_id") ? { sessionId: s("session_id")! } : {}),
          ...(s("work_dir") ? { workDir: s("work_dir")! } : {}),
        });
        return reply(200);
      // Align holds no per-agent fence after a run whose cleanup was unconfirmed, so there is
      // never anything to lift; answering 200 also stops the daemon's retries.
      case "process-cleanup-confirmed":
        return reply(200, { confirmed: false });
      case "cancel-ack":
        this.#tasks.delete(id);
        giveBack(entry);
        entry.handlers.onCancelled();
        return reply(200);
      case "supplements/claim": {
        const next = entry.supplements.shift();
        if (next) entry.claimed.set(next.id, next.text);
        return reply(
          200,
          next
            ? {
                comment_id: next.id,
                author_type: "member",
                author_name: "User",
                content: next.text,
              }
            : {},
        );
      }
      default: {
        const ack = op.match(/^supplements\/([^/]+)\/ack$/);
        if (ack) {
          const text = entry.claimed.get(ack[1]!);
          entry.claimed.delete(ack[1]!);
          if (text !== undefined && body.delivered !== true) entry.handlers.onUndelivered(text);
        }
        return reply(200);
      }
    }
  }
}

/** Text steered into a turn the daemon never got to claim before it ended goes back to the caller. */
function giveBack(entry: Entry): void {
  for (const { text } of entry.supplements.splice(0)) entry.handlers.onUndelivered(text);
}

/** The request body, or `null` past `limit` bytes. */
async function readBody(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
