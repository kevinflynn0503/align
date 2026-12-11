import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import { fileURLToPath } from "node:url";

const workbenchSrc = fileURLToPath(new URL("../../packages/ui/src/", import.meta.url));
const workbenchPublic = fileURLToPath(new URL("../../packages/ui/public/", import.meta.url));
const realHostSrc = fileURLToPath(new URL("../../packages/real-host/src/", import.meta.url));
const cliSrc = fileURLToPath(new URL("../../packages/cli/src/", import.meta.url));

export default defineConfig({
  // Workspace packages are bundled into main so the packaged app never
  // resolves linked source directories; only Electron/Node built-ins and the
  // few real npm deps stay external.
  main: {
    plugins: [
      externalizeDepsPlugin({
        exclude: [
          "@align/real-host",
          "@align/contracts",
          "@align/cli",
          "commander",
          "electron-updater",
        ],
      }),
    ],
    build: {
      // Vite derives this from the modules that actually reach the bundle and
      // copies each dependency's installed license text into the artifact.
      license: { fileName: "third-party-licenses-main.txt" },
      // linkedom loads the optional `canvas` package inside try/catch; leave
      // that require alone so the fallback runs instead of a load-time throw.
      commonjsOptions: { ignore: ["canvas"] },
      rollupOptions: {
        // esbuild's JS API locates and spawns its platform package at runtime;
        // bundling it changes __dirname and is explicitly unsupported upstream.
        external: ["esbuild"],
        // Three entries land in out/main: the Electron main process, the
        // `align-host` process the app starts (packaged as
        // `resources/host/main.js`), and the MCP shim, which RealHost looks
        // for as `mcp-stdio.js` next to whichever of the two is running.
        input: {
          index: "src/main/index.ts",
          main: `${realHostSrc}platform/main.ts`,
          "mcp-launcher": `${realHostSrc}coordination/mcp/launcher.ts`,
          "mcp-stdio": `${realHostSrc}coordination/mcp-stdio.ts`,
          cli: `${cliSrc}main.ts`,
        },
        output: { entryFileNames: "[name].js" },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      license: { fileName: "third-party-licenses-preload.txt" },
      rollupOptions: { output: { format: "cjs", entryFileNames: "[name].cjs" } },
    },
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    build: { license: { fileName: "third-party-licenses-renderer.txt" } },
    // The ui package's static assets — the self-hosted Excalidraw fonts — are
    // copied next to index.html, where `window.EXCALIDRAW_ASSET_PATH` points.
    publicDir: workbenchPublic,
    resolve: {
      // Point at ui sources so `pnpm dev` hot-reloads UI edits across packages.
      alias: {
        "@align/ui/styles.css": `${workbenchSrc}styles.css`,
        "@align/ui": `${workbenchSrc}index.tsx`,
      },
    },
  },
});
