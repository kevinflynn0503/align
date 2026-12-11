import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

/*
 * Newline-delimited JSON-RPC 2.0 client over a child's stdio, used to probe
 * MCP servers. Answers are
 * correlated by `id` and may arrive out of order, so `id` is the only thing
 * that pairs a request with its answer; notifications and server-to-client
 * requests are handed to a sink.
 */

export type RpcId = number | string;
export type RpcParams = Record<string, unknown>;

export interface RpcSink {
  /** A server→client notification (`item/completed`, `turn/completed`, …). */
  notification(method: string, params: RpcParams): void;
  /** A server→client request; the sink must answer it through `respond`. */
  request(method: string, id: RpcId, params: RpcParams): void;
  /** A line this client could not use: bad JSON, or an envelope it does not know. */
  unusable(line: string): void;
  /** The stdio transport itself failed; callers must end any active operation. */
  failure?(error: Error): void;
}

export interface RpcClientOptions {
  /** Some JSON-RPC peers require ids to be strings instead of JSON numbers. */
  readonly stringIds?: boolean;
}

const record = (value: unknown): RpcParams =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as RpcParams) : {};

export class RpcClient {
  #nextId = 1;
  #pending = new Map<RpcId, { resolve(value: unknown): void; reject(error: Error): void }>();
  #dead: Error | null = null;

  constructor(
    private readonly stdin: Writable,
    stdout: Readable,
    private readonly sink: RpcSink,
    private readonly options: RpcClientOptions = {},
  ) {
    stdin.on("error", (error) => this.#transportFailed(error));
    stdout.on("error", (error) => this.#transportFailed(error));
    stdout.on("end", () => this.#transportFailed(new Error("RPC stdout closed")));
    createInterface({ input: stdout }).on("line", (line) => this.#accept(line));
  }

  request<T>(method: string, params: RpcParams): Promise<T> {
    if (this.#dead) return Promise.reject(this.#dead);
    const next = this.#nextId++;
    const id: RpcId = this.options.stringIds ? String(next) : next;
    return new Promise<T>((resolve, reject) => {
      this.#pending.set(id, { resolve: (value) => resolve(value as T), reject });
      if (!this.#write({ jsonrpc: "2.0", id, method, params })) {
        this.#pending.delete(id);
        reject(this.#dead ?? new Error(`${method}: stdin closed`));
      }
    });
  }

  notify(method: string, params: RpcParams): void {
    this.#write({ jsonrpc: "2.0", method, params });
  }

  respond(id: RpcId, result: unknown): void {
    this.#write({ jsonrpc: "2.0", id, result });
  }

  respondError(id: RpcId, message: string): void {
    this.#write({ jsonrpc: "2.0", id, error: { code: -32601, message } });
  }

  /** No further answers will arrive (the child is gone): fail everything waiting. */
  fail(error: Error): void {
    if (this.#dead) return;
    this.#dead = error;
    const waiting = [...this.#pending.values()];
    this.#pending.clear();
    for (const entry of waiting) entry.reject(error);
  }

  #transportFailed(error: Error): void {
    if (this.#dead) return;
    this.fail(error);
    try {
      this.sink.failure?.(error);
    } catch {
      // The transport is already unusable; a reporting hook cannot revive it.
    }
  }

  /**
   * A malformed line, an unknown envelope or a throwing sink must never take
   * the Run down, so every failure here becomes a logged line instead.
   */
  #accept(line: string): void {
    if (!line.trim()) return;
    try {
      const message = record(JSON.parse(line));
      const method = typeof message.method === "string" ? message.method : null;
      const id = message.id as RpcId | undefined;
      if (method !== null && id !== undefined)
        this.sink.request(method, id, record(message.params));
      else if (method !== null) this.sink.notification(method, record(message.params));
      else if (id !== undefined) this.#settle(id, message);
      else this.sink.unusable(line);
    } catch {
      try {
        this.sink.unusable(line);
      } catch {
        // The log tail is the last thing that may break a turn.
      }
    }
  }

  #settle(id: RpcId, message: RpcParams): void {
    const entry = this.#pending.get(id);
    if (!entry) {
      this.sink.unusable(`unmatched response id=${String(id)}`);
      return;
    }
    this.#pending.delete(id);
    const error = record(message.error);
    if (message.error !== undefined) {
      const text =
        typeof error.message === "string" ? error.message : JSON.stringify(message.error);
      entry.reject(new Error(text));
      return;
    }
    entry.resolve(message.result);
  }

  /** False when the child's stdin is already gone; a full buffer is still a write. */
  #write(message: unknown): boolean {
    if (this.#dead || this.stdin.destroyed || this.stdin.writableEnded) return false;
    try {
      this.stdin.write(`${JSON.stringify(message)}\n`);
      return true;
    } catch (error) {
      this.#transportFailed(error instanceof Error ? error : new Error(String(error)));
      return false;
    }
  }
}
