import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

import { copyRuntimeAssets } from "./build/runtime-assets.js";

/**
 * The demo frame: the product workbench (`@align/ui`) against the mock Host
 * (`@align/mock`), built as a static app into public/demo/ and opened from the
 * page. The site holds no copy of either package. Not committed.
 */
export default defineConfig({
  root: "demo",
  base: `${process.env.SITE_BASE ?? "/"}demo/`,
  plugins: [
    react(),
    tailwindcss(),
    copyRuntimeAssets(fileURLToPath(new URL("./public/demo/", import.meta.url))),
  ],
  resolve: { dedupe: ["react", "react-dom"] },
  build: {
    outDir: "../public/demo",
    emptyOutDir: true,
    chunkSizeWarningLimit: 8_000,
  },
});
