import { defineConfig } from "vitest/config";

/**
 * Vitest's default include walks emitted output as well as sources, and the
 * `test` turbo task depends on `^build`, so every package ran each suite twice:
 * once from `src` and once from a `dist` copy that survives deletion from
 * `src`. Scoping the run to `src` makes the count and the pass/fail signal
 * describe the working tree.
 *
 * Vitest resolves this file by walking up from the package directory, so a
 * package-level `vitest run` keeps its own directory as the project root.
 */
export default defineConfig({
  test: {
    include: ["**/src/**/*.test.ts", "**/src/**/*.test.tsx"],
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "**/out/**",
      "**/release/**",
      "**/.turbo/**",
      "third_party/**",
    ],
  },
});
