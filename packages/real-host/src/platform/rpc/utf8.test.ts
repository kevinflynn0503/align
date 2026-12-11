import { expect, it } from "vitest";
import { encode, LineDecoder } from "./protocol.js";

it("preserves multilingual messages at every byte boundary and across coalesced frames", () => {
  const message = { jsonrpc: "2.0" as const, id: 1, result: "中文🙂é" };
  const bytes = Buffer.from(encode(message) + encode(message));
  for (let at = 0; at <= bytes.length; at++) {
    const decoder = new LineDecoder();
    expect([...decoder.push(bytes.subarray(0, at)), ...decoder.push(bytes.subarray(at))]).toEqual([
      message,
      message,
    ]);
  }
});
