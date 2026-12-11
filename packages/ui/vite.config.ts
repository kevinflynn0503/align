import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * Browser dev server against the mock Host (docs/product/29 §4.1). The
 * desktop app bundles the same `src/` through electron-vite; this config only
 * serves `dev/`.
 */
export default defineConfig({
  root: "dev",
  // Static assets the bundler never sees: the Excalidraw canvas fonts it
  // fetches at runtime (`public/excalidraw/fonts`, see third_party/README.md).
  publicDir: "../public",
  plugins: [react(), tailwindcss()],
  server: { port: 5180, strictPort: true, open: false },
  test: {
    root: ".",
    environment: "./vitest.environment.ts",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    setupFiles: ["./vitest.setup.ts"],
    // A whole-app render plus scripted agents; the 5 s default fails under a loaded machine.
    testTimeout: 15_000,
    css: false,
    // Excalidraw's build imports a JSON module without an import attribute,
    // which Node refuses; run it through Vite like the bundle does.
    server: { deps: { inline: ["@excalidraw/excalidraw"] } },
  },
});
