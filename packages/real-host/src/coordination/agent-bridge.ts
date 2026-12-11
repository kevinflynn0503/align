import { McpProcessLeases } from "./mcp/process-leases.js";
import type { Language, Project, Run, Task } from "@align/contracts";
import { commandSchema, hostText } from "@align/contracts";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";

import type { RunStore } from "../work/run-store.js";
import { PendingAsks } from "./tools/asks.js";
import { cliLauncher } from "./node-runtime.js";
import { packagedResourcePath } from "./resources.js";
import { createRegistry } from "./tools/commands/index.js";
import {
  CommandError,
  type CommandContext,
  type CommandDeps,
  type HostCallbacks,
} from "./tools/registry.js";

export type { AskResult } from "./tools/asks.js";

/**
 * The loopback surface an Agent (and a person's terminal) reaches the product
 * through, docs/product/32 §7. `GET /commands` renders the registry and `POST /command` runs one.
 *
 * On start it writes `bridge.json` (so a terminal with no environment can find
 * the Host) and the `align` shim next to it.
 */

export interface BridgeContext {
  readonly run: Run;
  readonly task: Task | null;
  readonly context: readonly { path: string; content: string }[];
  readonly checks: readonly string[];
  readonly agentName: string;
  /** Language of the Host-authored texts this Run's tools produce. */
  readonly language: Language;
}

/** Everything `real-host.ts` hands the bridge beyond the store. */
export interface BridgeOptions {
  readonly repoRoot: string;
  /** Compiled `packages/cli/dist/main.js`; the shim execs it. */
  readonly cliEntryPath?: string | undefined;
  /** Defaults to the parent of `RunStore.dir`, i.e. `~/.align`. */
  readonly stateDir?: string | undefined;
  project(): Promise<Project | null>;
}

/**
 * A technical backstop against a runaway send loop (two runs answering each
 * other forever), not a rule about what an agent may do: far above anything a
 * real conversation needs.
 */
const SEND_LIMIT = 500;

export class AgentBridge {
  readonly #processLeases: McpProcessLeases;
  #stopping = false;
  #closing: Promise<void> | null = null;
  #server: Server | null = null;
  #port = 0;
  readonly #tokens = new Map<string, string>(); // token -> runId
  readonly #contexts = new Map<string, () => Promise<BridgeContext>>();
  readonly #asks: PendingAsks;
  readonly #summaries = new Map<string, string>();
  readonly #sends = new Map<string, number>();
  readonly #registry = createRegistry();
  readonly #deps: CommandDeps;
  readonly #userToken = randomUUID();

  constructor(
    private readonly store: RunStore,
    host: HostCallbacks,
    private readonly options: BridgeOptions,
  ) {
    this.#processLeases = new McpProcessLeases(store);
    this.#asks = new PendingAsks(store);
    this.#deps = {
      host,
      store,
      bridge: {
        ask: (input) => this.#asks.park(input),
        declareSummary: (runId, summary) => void this.#summaries.set(runId, summary),
        guardSend: (runId) => this.#guardSend(runId),
        recordSend: (runId) => void this.#sends.set(runId, (this.#sends.get(runId) ?? 0) + 1),
        url: () => this.url,
      },
    };
  }

  async start(): Promise<void> {
    if (this.#server) return;
    this.#stopping = false;
    this.#closing = null;
    this.#server = createServer((req, res) => {
      // A context that cannot be read must answer 500, not escape as an unhandled
      // rejection that takes the Host with it and leaves the agent's call hanging.
      this.#handle(req, res).catch(() => {
        if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
        if (!res.writableEnded) res.end(JSON.stringify({ error: "internal error" }));
      });
    });
    await new Promise<void>((resolve) => this.#server!.listen(0, "127.0.0.1", resolve));
    this.#port = (this.#server.address() as AddressInfo).port;
    this.#publish();
  }

  stop(): Promise<void> {
    this.#stopping = true;
    this.#asks.releaseAll();
    return (this.#closing ??= (async () => {
      try {
        await this.#processLeases.releaseAll();
      } finally {
        const server = this.#server;
        this.#server = null;
        this.#tokens.clear();
        this.#contexts.clear();
        if (server) {
          server.closeAllConnections();
          await new Promise<void>((resolve) => server.close(() => resolve()));
        }
      }
    })());
  }

  releaseProcesses(runId: string): Promise<void> {
    return this.#processLeases.release(runId);
  }

  get url(): string {
    return `http://127.0.0.1:${this.#port}`;
  }

  /** The token a person's terminal uses; also written into `bridge.json`. */
  get userToken(): string {
    return this.#userToken;
  }

  get stateDir(): string {
    return this.options.stateDir ?? dirname(this.store.dir);
  }

  /** Register a Run; returns the token its MCP shim and `align` must present. */
  register(runId: string, context: () => Promise<BridgeContext>): string {
    const token = randomUUID();
    this.#processLeases.open(runId);
    this.#tokens.set(token, runId);
    this.#contexts.set(runId, context);
    return token;
  }

  async release(runId: string): Promise<void> {
    try {
      await this.releaseProcesses(runId);
    } finally {
      this.#releaseToken(runId);
    }
  }

  #releaseToken(runId: string): void {
    for (const [t, id] of this.#tokens) if (id === runId) this.#tokens.delete(t);
    this.#contexts.delete(runId);
    this.#sends.delete(runId);
    this.#asks.releaseAll(runId);
  }

  summaryOf(runId: string): string | undefined {
    return this.#summaries.get(runId);
  }

  /**
   * Called by the Host when a human resolves an Inbox item. The text reaches
   * the waiting `task ask` untouched; how it is read depends on the item kind
   * (see `AskResult`). Returns `false` if nothing was waiting on that item.
   */
  answer(itemId: string, answer: string): boolean {
    return this.#asks.answer(itemId, answer);
  }

  /**
   * `bridge.json` tells a terminal with no environment where the Host is, and
   * `bin/align` is the shim stream H prepends to an Agent's PATH. There is
   * one bridge per open repository, so the file goes into that repository's
   * own state directory (`projects/<repo-hash>/`); the CLI finds it by hashing
   * the repository it is run inside.
   */
  #publish(): void {
    const dir = this.stateDir;
    try {
      mkdirSync(join(dir, "bin"), { recursive: true });
      mkdirSync(this.store.dir, { recursive: true });
      writeFileSync(
        join(this.store.dir, "bridge.json"),
        JSON.stringify(
          {
            url: this.url,
            userToken: this.#userToken,
            repoRoot: this.options.repoRoot,
            pid: process.pid,
            startedAt: new Date().toISOString(),
          },
          null,
          2,
        ),
      );
      const shim = join(dir, "bin", "align");
      writeFileSync(shim, cliLauncher(this.cliEntryPath, this.stateDir));
      chmodSync(shim, 0o755);
    } catch {
      // A read-only state directory costs the terminal entry point, not the Run.
    }
  }

  /** Compiled CLI entry: the option, else `packages/cli/dist/main.js` next to us. */
  get cliEntryPath(): string {
    if (this.options.cliEntryPath) return this.options.cliEntryPath;
    const configured = process.env.ALIGN_CLI_ENTRY?.trim() || packagedResourcePath("cli.js");
    if (configured) return configured;
    const beside = join(import.meta.dirname, "..", "..", "..", "cli", "dist", "main.js");
    if (existsSync(beside)) return beside;
    try {
      return createRequire(import.meta.url).resolve("@align/cli/dist/main.js");
    } catch {
      return beside;
    }
  }

  #guardSend(runId: string): CommandError | null {
    if ((this.#sends.get(runId) ?? 0) < SEND_LIMIT) return null;
    const text = hostText(undefined);
    return new CommandError(
      "send_limit",
      text.errors.sendLoopLimit(SEND_LIMIT),
      text.hints.sendLoopLimit,
    );
  }

  // ── HTTP ─────────────────────────────────────────────────────────────
  async #handle(
    req: import("node:http").IncomingMessage,
    res: import("node:http").ServerResponse,
  ): Promise<void> {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const token = String(req.headers["x-align-token"] ?? "");
    const runId = this.#tokens.get(token);
    if (!runId && token !== this.#userToken) return send(401, { error: "unknown token" });
    if (req.method === "POST" && req.url === "/process-lease") {
      if (!runId || this.#stopping) return send(403, { error: "process lease unavailable" });
      try {
        const body = JSON.parse(await readBody(req)) as { pid?: unknown };
        if (this.#stopping || this.#tokens.get(token) !== runId || typeof body.pid !== "number")
          return send(403, { error: "process lease unavailable" });
        this.#processLeases.register(runId, body.pid);
        return send(200, { leased: true });
      } catch {
        return send(403, { error: "process ancestry could not be verified" });
      }
    }
    const ctx = await this.#context(runId ?? null);

    if (req.method === "GET" && req.url === "/commands")
      return send(200, {
        language: ctx.language,
        runId: ctx.runId,
        taskId: ctx.taskId,
        // `schema` is the descriptor's parameters rendered for MCP; the CLI
        // builds its subcommands from `params` instead. Same source either way.
        commands: this.#registry
          .descriptors()
          .map((d) => ({ ...d, schema: commandSchema(d, "en") })),
      });
    if (!(req.method === "POST" && req.url === "/command"))
      return send(404, { error: "not found" });

    let body: { name?: string; args?: Record<string, unknown> } = {};
    try {
      body = JSON.parse(await readBody(req)) as typeof body;
    } catch {
      return send(400, { error: "bad json" });
    }
    const name = String(body.name ?? "");
    try {
      const result = await this.#registry.run(ctx, name, body.args ?? {});
      send(200, { result });
    } catch (error) {
      const failure = error as Partial<CommandError> & Error;
      send(200, {
        error: {
          code: failure.code ?? "error",
          message: failure.message,
          hint: failure.hint ?? hostText(ctx.language).hints.unknownCommand,
        },
      });
    }
  }

  /** The caller's identity: which Run, which Agent, which language. Attribution only. */
  async #context(runId: string | null): Promise<CommandContext> {
    const project = await this.options.project();
    const bridgeContext = runId ? await this.#contexts.get(runId)?.() : undefined;
    return {
      runId,
      agentId: bridgeContext?.run.agentId ?? null,
      // A chat Run carries `taskId: ""`; that is "no task", not a task named "".
      taskId: bridgeContext?.task?.id || bridgeContext?.run.taskId || null,
      agentName: bridgeContext?.agentName ?? "",
      language: bridgeContext?.language ?? project?.language ?? "zh",
      project,
      deps: this.#deps,
    };
  }
}

function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c: Buffer) => (data += c.toString("utf8")));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}
