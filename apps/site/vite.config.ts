import { defineConfig } from "vite";

/**
 * Static one-composition marketing site. Demo and showcase have their own
 * React/Tailwind build configs; the landing page is plain TypeScript and CSS.
 */
export default defineConfig({
  // GitHub Pages serves the site under /<repo>/; SITE_BASE says so at build time.
  base: process.env.SITE_BASE ?? "/",
  server: { port: 5173, strictPort: true, open: false },
  preview: { port: 4173, strictPort: true, open: false },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
