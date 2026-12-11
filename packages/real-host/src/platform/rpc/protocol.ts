import type { Change, TimelineEvent } from "@align/contracts";
import { HOST_METHODS, HOST_METHOD_SET } from "@align/contracts";
import { StringDecoder } from "node:string_decoder";

/**
 * The wire between a client and the Host process (docs/product/32 §10.5):
 * JSON-RPC 2.0, one message per line, over a unix socket. Method names are the
 * `Host` interface's own; `subscribe` and `runStream` turn into server pushes.
 */

export const PROTOCOL_VERSION = 1;

/**
 * Every `Host` method a client may call and get one answer back for: the one
 * list in `@align/contracts`, which a `tsc` error keeps equal to `keyof Host`.
 * Kept under its wire name because that is what this protocol calls it.
 */
export const CALL_METHODS = HOST_METHODS;

export type CallMethod = (typeof CALL_METHODS)[number];

export const CALL_METHOD_SET: ReadonlySet<string> = HOST_METHOD_SET;

export const ERROR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  internal: -32603,
  unauthorized: -32001,
} as const;

export interface HelloParams {
  readonly token: string;
  /** Who is connecting, for the Host log: `desktop`, `cli`, `mcp`. */
  readonly client: string;
}

export interface CallParams {
  readonly args?: readonly unknown[];
}

export interface RpcRequest {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly method: string;
  readonly params?: CallParams | HelloParams | { sub: string };
}

export interface RpcResponse {
  readonly jsonrpc: "2.0";
  readonly id: number;
  readonly result?: unknown;
  readonly error?: { readonly code: number; readonly message: string };
}

export type RpcNotification =
  | { readonly jsonrpc: "2.0"; readonly method: "change"; readonly params: Change }
  | {
      readonly jsonrpc: "2.0";
      readonly method: "runEvent";
      readonly params: { readonly sub: string; readonly event: TimelineEvent };
    }
  | {
      readonly jsonrpc: "2.0";
      readonly method: "runEventEnd";
      readonly params: { readonly sub: string; readonly error?: string };
    };

export type RpcMessage = RpcRequest | RpcResponse | RpcNotification;

export function encode(message: RpcMessage): string {
  return `${JSON.stringify(message)}\n`;
}

/** Splits a socket's byte stream into whole JSON messages. */
export class LineDecoder {
  #buffer = "";
  readonly #decoder = new StringDecoder("utf8");

  push(chunk: Buffer | string): unknown[] {
    this.#buffer += this.#decoder.write(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    const out: unknown[] = [];
    let index = this.#buffer.indexOf("\n");
    while (index >= 0) {
      const line = this.#buffer.slice(0, index).trim();
      this.#buffer = this.#buffer.slice(index + 1);
      if (line) {
        try {
          out.push(JSON.parse(line));
        } catch {
          out.push({
            jsonrpc: "2.0",
            id: 0,
            error: { code: ERROR.parse, message: line.slice(0, 200) },
          });
        }
      }
      index = this.#buffer.indexOf("\n");
    }
    return out;
  }
}
