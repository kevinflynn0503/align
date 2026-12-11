import { defineConfig, mergeConfig } from "vitest/config";

import base from "../../vitest.config.js";

/**
 * Most of this package's tests spawn real child processes (fake CLIs, the
 * align shim, a fake app-server, a fake ACP agent, the Host itself). Twenty
 * files doing that at once on one machine makes any 5-second budget a coin
 * toss, so files run one after another and every test gets the time a real
 * process needs. Total wall time stays around a minute.
 */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      fileParallelism: false,
      setupFiles: ["src/daemon/fake-daemon.setup.ts"],
      testTimeout: 30_000,
      hookTimeout: 30_000,
    },
  }),
);
