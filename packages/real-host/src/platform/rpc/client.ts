import {
  HOST_METHODS,
  hostCallForwards,
  type HostIdleShutdownReceipt,
  type Change,
  type Host,
  type HostCallSurface,
  type TimelineEvent,
} from "@align/contracts";
import { connect, type Socket } from "node:net";

import { encode, LineDecoder, type RpcResponse } from "./protocol.js";

/**
 * The `Host` interface as seen from another process. Used by the Electron main
 * process (which re-exposes it to the renderer over IPC) and by the `align`
 * CLI. Streams arrive as pushes and are handed back as the same async
 * iterable the in-process Host returns.
 */

/**
 * One live `runStream`. Events are collected as they arrive — the first of
 * them can share a socket chunk with the reply that names the subscription —
 * and the iterator drains them.
 */
interface StreamState {
  readonly events: TimelineEvent[];
  ended: boolean;
  error?: string;
  wake?: (() => void) | undefined;
}

/**
 * Every named call is generated from the one `HOST_METHODS` list rather than
 * written out 112 times, so this client's surface is equal to the Host's by
 * construction. They are installed on the instance, which is why the exported
 * `RpcClient` is the class's instance type intersected with `HostCallSurface`:
 * that intersection, not a declaration merge, is what tells a caller the
 * methods are there, and `_RpcClientIsAHost` below keeps the whole thing a
 * `Host`.
 */
class HostRpcClient {
  #next = 1;
  #closed = false;
  readonly #pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  readonly #listeners = new Set<(change: Change) => void>();
  readonly #closeListeners = new Set<(reason: string) => void>();
  readonly #streams = new Map<string, StreamState>();

  private constructor(private readonly socket: Socket) {
    const decoder = new LineDecoder();
    socket.on("data", (chunk) => {
      for (const message of decoder.push(chunk)) this.#receive(message as Record<string, unknown>);
    });
    socket.on("close", () => this.#fail(new Error("host connection closed")));
    socket.on("error", (error) => this.#fail(error));
    Object.assign(
      this,
      hostCallForwards(HOST_METHODS, (method, args) => this.#request(method, { args })),
    );
  }

  /** Connects and greets; rejects when the socket or the token is refused. */
  static async connect(socketPath: string, token: string, client = "desktop"): Promise<RpcClient> {
    const socket = await new Promise<Socket>((resolve, reject) => {
      const s = connect(socketPath);
      s.setTimeout(3000, () => {
        s.destroy();
        reject(new Error("Host connection timed out"));
      });
      s.once("connect", () => {
        s.setTimeout(0);
        s.off("error", reject);
        resolve(s);
      });
      s.once("error", reject);
    });
    const rpc = new HostRpcClient(socket);
    const timer = setTimeout(() => {
      rpc.#fail(new Error("Host handshake timed out"));
      rpc.close();
    }, 3000);
    try {
      await rpc.#request("hello", { token, client });
      await rpc.#request("subscribe");
    } catch (error) {
      rpc.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
    // Subscribed from the first moment: a `subscribe()` that had to wait for a
    // round trip would silently drop the changes made while it travelled.
    // The constructor installed the generated calls; this is where that becomes
    // part of the type, and the only place the two claims are joined by hand.
    return rpc as RpcClient;
  }

  requestIdleShutdown(): Promise<HostIdleShutdownReceipt> {
    return this.#request("requestIdleShutdown") as Promise<HostIdleShutdownReceipt>;
  }

  close(): void {
    this.#closeListeners.clear();
    this.#closed = true;
    this.socket.destroy();
  }

  /** Told when the Host went away: the caller reconnects, or says so. */
  onClosed(listener: (reason: string) => void): () => void {
    this.#closeListeners.add(listener);
    return () => this.#closeListeners.delete(listener);
  }

  #fail(error: Error): void {
    const first = !this.#closed;
    this.#closed = true;
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
    for (const stream of this.#streams.values()) {
      stream.ended = true;
      stream.error = error.message;
      stream.wake?.();
    }
    if (first) for (const listener of this.#closeListeners) listener(error.message);
  }

  #stream(sub: string): StreamState {
    const existing = this.#streams.get(sub);
    if (existing) return existing;
    const created: StreamState = { events: [], ended: false };
    this.#streams.set(sub, created);
    return created;
  }

  #receive(message: Record<string, unknown>): void {
    if (typeof message.id === "number" && ("result" in message || "error" in message)) {
      const pending = this.#pending.get(message.id);
      if (!pending) return;
      this.#pending.delete(message.id);
      const response = message as unknown as RpcResponse;
      if (response.error) pending.reject(new Error(response.error.message));
      else pending.resolve(response.result);
      return;
    }
    const params = (message.params ?? {}) as Record<string, unknown>;
    if (message.method === "change")
      for (const l of this.#listeners) l(params as unknown as Change);
    else if (message.method === "runEvent") {
      const stream = this.#stream(String(params.sub));
      stream.events.push(params.event as TimelineEvent);
      stream.wake?.();
    } else if (message.method === "runEventEnd") {
      const stream = this.#stream(String(params.sub));
      stream.ended = true;
      if (params.error) stream.error = String(params.error);
      stream.wake?.();
    }
  }

  #request(method: string, params?: unknown): Promise<unknown> {
    if (this.#closed) return Promise.reject(new Error("host connection closed"));
    const id = this.#next++;
    return new Promise<unknown>((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.socket.write(
        encode({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) } as never),
      );
    });
  }

  subscribe(listener: (change: Change) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  runStream(runId: string): AsyncIterable<TimelineEvent> {
    const open = (): Promise<{ sub: string; state: StreamState }> =>
      this.#request("runStream", { args: [runId] }).then((result) => {
        const sub = String((result as { sub: string }).sub);
        return { sub, state: this.#stream(sub) };
      });
    const forget = (sub: string) => this.#streams.delete(sub);
    const cancel = (sub: string) =>
      this.#request("runStreamCancel", { sub }).catch(() => undefined);
    return {
      [Symbol.asyncIterator]() {
        const ready = open();
        let sub: string | null = null;
        return {
          async next(): Promise<IteratorResult<TimelineEvent>> {
            const stream = await ready;
            sub = stream.sub;
            const state = stream.state;
            while (!state.events.length && !state.ended)
              await new Promise<void>((r) => (state.wake = r));
            state.wake = undefined;
            if (state.events.length) return { value: state.events.shift()!, done: false };
            forget(stream.sub);
            if (state.error) throw new Error(state.error);
            return { value: undefined, done: true };
          },
          async return(): Promise<IteratorResult<TimelineEvent>> {
            const target =
              sub ??
              (await ready.then(
                (s) => s.sub,
                () => null,
              ));
            if (target) {
              sub = target;
              forget(target);
              await cancel(target);
            }
            return { value: undefined, done: true };
          },
        };
      },
    };
  }
}

/** The `Host` over a socket: the session's own members plus the generated calls. */
export type RpcClient = HostRpcClient & HostCallSurface;

export const RpcClient: {
  connect(socketPath: string, token: string, client?: string): Promise<RpcClient>;
} = HostRpcClient;

/** What `implements Host` used to say, now that the type is an intersection. */
type Assert<T extends true> = T;
type _RpcClientIsAHost = Assert<RpcClient extends Host ? true : false>;
