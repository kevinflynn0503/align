import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

import { copyRuntimeAssets } from "./build/runtime-assets.js";

export default defineConfig({
  root: "showcase",
  base: `${process.env.SITE_BASE ?? "/"}showcase/`,
  plugins: [
    react(),
    tailwindcss(),
    copyRuntimeAssets(fileURLToPath(new URL("./public/showcase/", import.meta.url))),
  ],
  resolve: { dedupe: ["react", "react-dom"] },
  build: {
    outDir: "../public/showcase",
    emptyOutDir: true,
    chunkSizeWarningLimit: 8_000,
  },
});
