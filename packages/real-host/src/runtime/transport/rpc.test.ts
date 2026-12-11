import { spawn } from "node:child_process";
import { once } from "node:events";
import { expect, test } from "vitest";

import { RpcClient } from "./rpc.js";

test("an asynchronous real-pipe write failure rejects pending RPC without escaping", async () => {
  const child = spawn(
    process.execPath,
    [
      "-e",
      'require("node:fs").closeSync(0); process.stdout.write("ready\\n"); setTimeout(() => {}, 5000)',
    ],
    { stdio: ["pipe", "pipe", "ignore"] },
  );
  let ready!: () => void;
  let failed!: (error: Error) => void;
  const childReady = new Promise<void>((resolve) => (ready = resolve));
  const transportFailed = new Promise<Error>((resolve) => (failed = resolve));
  const rpc = new RpcClient(child.stdin!, child.stdout!, {
    notification: () => {},
    request: () => {},
    unusable: (line) => {
      if (line === "ready") ready();
    },
    failure: failed,
  });

  try {
    await childReady;
    const request = rpc.request("thread/start", {});
    const requestError = request.then(
      () => null,
      (error: unknown) => error,
    );
    const [streamError, rejection] = await Promise.all([transportFailed, requestError]);
    expect(streamError).toBeInstanceOf(Error);
    expect(rejection).toBe(streamError);
  } finally {
    child.kill("SIGTERM");
    if (child.exitCode === null) await once(child, "close");
  }
});
