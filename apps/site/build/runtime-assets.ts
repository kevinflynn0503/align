import { cp, mkdir, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

/*
 * Assets the bundler never sees. The workbench fetches the Excalidraw canvas
 * fonts at runtime from a path derived from the page, and ships the icon-set
 * notices its bundle owes; both the demo frame and the showcase render the same
 * product UI, so both need them beside their own `index.html`.
 */
const uiPublic = fileURLToPath(new URL("../../../packages/ui/public/", import.meta.url));
const desktopNotices = fileURLToPath(new URL("../../desktop/build/", import.meta.url));

/** `target` is the built directory the assets land in, with a trailing slash. */
export function copyRuntimeAssets(target: string): Plugin {
  return {
    name: "align-site-runtime-assets",
    apply: "build",
    async closeBundle() {
      const fontsSource = `${uiPublic}excalidraw/fonts`;
      const fontsTarget = `${target}excalidraw/fonts`;
      await mkdir(fontsTarget, { recursive: true });
      for (const family of await readdir(fontsSource, { withFileTypes: true })) {
        if (!family.isDirectory() || family.name === "Liberation") continue;
        await cp(`${fontsSource}/${family.name}`, `${fontsTarget}/${family.name}`, {
          recursive: true,
        });
      }

      const noticesTarget = `${target}third-party`;
      await mkdir(noticesTarget, { recursive: true });
      for (const name of ["lobe-icons-LICENSE.txt", "octicons-LICENSE.txt"]) {
        await cp(`${uiPublic}third-party/${name}`, `${noticesTarget}/${name}`);
      }
      for (const name of [
        "excalidraw-font-licenses.txt",
        "SIL-OFL-1.1.txt",
        "third-party-license-supplement.txt",
      ]) {
        await cp(`${desktopNotices}${name}`, `${noticesTarget}/${name}`);
      }
    },
  };
}
