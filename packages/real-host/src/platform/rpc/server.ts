import type { HostIdleShutdownReceipt, Host } from "@align/contracts";
import { chmodSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";

import {
  CALL_METHOD_SET,
  encode,
  ERROR,
  type HelloParams,
  LineDecoder,
  type RpcMessage,
  type RpcRequest,
} from "./protocol.js";
import { redactDiagnosticText } from "../../runtime/redact.js";

/**
 * Serves the Host over a unix socket. A connection says `hello` with the
 * Host's token before anything else; a wrong token is closed on. Each greeted
 * connection gets a session of its own, so two clients can be on two
 * repositories at once (32 §4.4 rule 6); `subscribe` and `runStream` become
 * pushes to the client that asked for them, off that client's session.
 */

/** A `Host` the server may also dispose of when the socket goes. */
export type HostSession = Host & { close?(graceMs?: number): Promise<void> };

export interface RpcServerOptions {
  readonly socketPath: string;
  readonly token: string;
  /** Called whenever a client connects or drops; the idle timer watches this. */
  readonly onClients?: (count: number) => void;
  readonly onLog?: (line: string) => void;
  readonly requestIdleShutdown?: (rpcBusy: boolean) => HostIdleShutdownReceipt;
  /** Called after the accepted response has flushed to its authenticated requester. */
  readonly onIdleShutdownAccepted?: () => void;
}

interface Client {
  readonly socket: Socket;
  greeted: boolean;
  subscribed: boolean;
  readonly streams: Map<string, { cancelled: boolean }>;
  host: HostSession | null;
  unsubscribe: (() => void) | null;
}

export class RpcServer {
  readonly #clients = new Set<Client>();
  #server: Server | null = null;
  #streamId = 0;
  #calls = 0;
  #shutdownAccepted = false;

  constructor(
    private readonly createSession: () => HostSession,
    private readonly options: RpcServerOptions,
  ) {}

  get clientCount(): number {
    return [...this.#clients].filter((c) => c.greeted).length;
  }

  async listen(): Promise<void> {
    rmSync(this.options.socketPath, { force: true });
    const server = createServer((socket) => this.#accept(socket));
    this.#server = server;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.options.socketPath, () => {
        server.off("error", reject);
        resolve();
      });
    });
    if (process.platform !== "win32") {
      try {
        chmodSync(this.options.socketPath, 0o600);
      } catch {
        // A socket we cannot chmod is still ours; the token is the real guard.
      }
    }
  }

  async close(): Promise<void> {
    const clients = [...this.#clients];
    this.#clients.clear();
    for (const client of clients) {
      this.#dispose(client);
      client.socket.destroy();
    }
    const server = this.#server;
    this.#server = null;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(this.options.socketPath, { force: true });
  }

  #send(client: Client, message: RpcMessage): void {
    if (!client.socket.destroyed) client.socket.write(encode(message));
  }

  #accept(socket: Socket): void {
    const client: Client = {
      socket,
      greeted: false,
      subscribed: false,
      streams: new Map(),
      host: null,
      unsubscribe: null,
    };
    this.#clients.add(client);
    const decoder = new LineDecoder();
    socket.on("data", (chunk) => {
      for (const message of decoder.push(chunk)) void this.#handle(client, message as RpcRequest);
    });
    const drop = () => {
      if (!this.#clients.delete(client)) return;
      for (const stream of client.streams.values()) stream.cancelled = true;
      this.#dispose(client);
      this.options.onClients?.(this.clientCount);
    };
    socket.on("close", drop);
    socket.on("error", drop);
  }

  /** The connection is over: stop listening for it and let its session go. */
  #dispose(client: Client): void {
    client.unsubscribe?.();
    client.unsubscribe = null;
    const host = client.host;
    client.host = null;
    void host?.close?.().catch(() => undefined);
  }

  async #handle(client: Client, request: RpcRequest): Promise<void> {
    const id = typeof request?.id === "number" ? request.id : 0;
    const fail = (code: number, message: string) =>
      this.#send(client, { jsonrpc: "2.0", id, error: { code, message } });

    if (!client.greeted) {
      const params = request?.params as HelloParams | undefined;
      if (request?.method !== "hello" || params?.token !== this.options.token) {
        fail(ERROR.unauthorized, "unauthorized");
        client.socket.end();
        return;
      }
      client.greeted = true;
      client.host = this.createSession();
      client.unsubscribe = client.host.subscribe((change) => {
        if (client.subscribed)
          this.#send(client, { jsonrpc: "2.0", method: "change", params: change });
      });
      this.options.onLog?.(`client connected: ${params.client}`);
      this.options.onClients?.(this.clientCount);
      this.#send(client, { jsonrpc: "2.0", id, result: { ok: true } });
      return;
    }

    if (request.method === "requestIdleShutdown") {
      if (!this.options.requestIdleShutdown || !this.options.onIdleShutdownAccepted) {
        fail(ERROR.methodNotFound, "safe idle shutdown unavailable");
        return;
      }
      const result = this.options.requestIdleShutdown(this.#calls > 0);
      if (result.status === "accepted") this.#shutdownAccepted = true;
      client.socket.write(encode({ jsonrpc: "2.0", id, result }), () => {
        if (result.status === "accepted") this.options.onIdleShutdownAccepted?.();
      });
      return;
    }
    if (this.#shutdownAccepted) {
      fail(ERROR.internal, "Host is closing");
      return;
    }
    this.#calls++;
    try {
      this.#send(client, { jsonrpc: "2.0", id, result: await this.#dispatch(client, request) });
    } catch (error) {
      const rawCode =
        typeof error === "object" && error !== null && "code" in error
          ? (error as { code?: unknown }).code
          : undefined;
      const code =
        typeof rawCode === "number" && Number.isInteger(rawCode) ? rawCode : ERROR.internal;
      fail(code, redactDiagnosticText(error, [this.options.token]));
    } finally {
      this.#calls--;
    }
  }

  async #dispatch(client: Client, request: RpcRequest): Promise<unknown> {
    const method = request.method;
    const host = client.host;
    if (!host) throw new Error("no session");
    const args = ((request.params as { args?: unknown[] } | undefined)?.args ?? []) as unknown[];
    if (method === "subscribe") {
      client.subscribed = true;
      return { ok: true };
    }
    if (method === "unsubscribe") {
      client.subscribed = false;
      return { ok: true };
    }
    if (method === "runStream") return this.#startStream(client, String(args[0] ?? ""));
    if (method === "runStreamCancel") {
      const sub = String((request.params as { sub?: string } | undefined)?.sub ?? "");
      const stream = client.streams.get(sub);
      if (stream) stream.cancelled = true;
      return { ok: true };
    }
    if (!CALL_METHOD_SET.has(method)) {
      const error = new Error(`unknown method: ${method}`);
      Object.assign(error, { code: ERROR.methodNotFound });
      throw error;
    }
    const fn = (host as unknown as Record<string, (...a: unknown[]) => unknown>)[method];
    if (typeof fn !== "function") throw new Error(`method not available: ${method}`);
    return (await fn.apply(host, args)) ?? null;
  }

  /** Answers with a subscription id, then pushes that Run's events until it ends. */
  #startStream(client: Client, runId: string): { sub: string } {
    const sub = String(++this.#streamId);
    const state = { cancelled: false };
    client.streams.set(sub, state);
    // After the reply: the client must know its subscription id before events
    // for it arrive on the same socket.
    setImmediate(() => void this.#pump(client, sub, runId, state));
    return { sub };
  }

  async #pump(
    client: Client,
    sub: string,
    runId: string,
    state: { cancelled: boolean },
  ): Promise<void> {
    try {
      const host = client.host;
      if (!host) return;
      for await (const event of host.runStream(runId)) {
        if (state.cancelled || client.socket.destroyed) break;
        this.#send(client, { jsonrpc: "2.0", method: "runEvent", params: { sub, event } });
      }
      this.#send(client, { jsonrpc: "2.0", method: "runEventEnd", params: { sub } });
    } catch (error) {
      this.#send(client, {
        jsonrpc: "2.0",
        method: "runEventEnd",
        params: { sub, error: redactDiagnosticText(error, [this.options.token]) },
      });
    } finally {
      client.streams.delete(sub);
    }
  }
}
