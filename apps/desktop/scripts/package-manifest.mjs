import { createRequire } from "node:module";
import { cp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const source = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const out = new URL("../out/", import.meta.url);
const realHostManifest = await realpath(
  new URL("../../../packages/real-host/package.json", import.meta.url),
);
const realHostRequire = createRequire(realHostManifest);
const esbuildManifest = realHostRequire.resolve("esbuild/package.json");
const esbuild = JSON.parse(await readFile(esbuildManifest, "utf8"));
const esbuildRequire = createRequire(esbuildManifest);
const nativePackages = [];
for (const name of Object.keys(esbuild.optionalDependencies ?? {})) {
  try {
    const manifest = esbuildRequire.resolve(`${name}/package.json`);
    const value = JSON.parse(await readFile(manifest, "utf8"));
    if (
      value.version === esbuild.version &&
      value.os?.includes(process.platform) &&
      value.cpu?.includes(process.arch)
    )
      nativePackages.push({ name, manifest });
  } catch {
    // pnpm installs only the optional package for this build machine.
  }
}
if (esbuild.version !== "0.25.12" || nativePackages.length !== 1)
  throw new Error(
    `Expected esbuild 0.25.12 and one native package for ${process.platform}/${process.arch}, found ${esbuild.version} and ${nativePackages.map((entry) => entry.name).join(", ") || "none"}`,
  );
const native = nativePackages[0];
const modules = join(fileURLToPath(out), "node_modules");
await rm(modules, { recursive: true, force: true });
await mkdir(join(modules, "@esbuild"), { recursive: true });
await cp(dirname(esbuildManifest), join(modules, "esbuild"), {
  recursive: true,
  dereference: true,
});
await cp(
  dirname(native.manifest),
  join(modules, "@esbuild", native.name.slice("@esbuild/".length)),
  {
    recursive: true,
    dereference: true,
  },
);
const packaged = {
  name: source.name,
  version: source.version,
  productName: source.productName,
  description: source.description,
  author: source.author,
  private: true,
  type: "module",
  main: "main/index.js",
  // The in-process Host resolves the same external compiler under
  // ALIGN_RESOURCE_DIR as the standalone Host; app.asar has no executable.
  dependencies: {},
};

await writeFile(
  new URL("../out/package.json", import.meta.url),
  `${JSON.stringify(packaged, null, 2)}\n`,
);
await writeFile(
  new URL("../out/esbuild-runtime.json", import.meta.url),
  `${JSON.stringify(
    {
      api: { name: "esbuild", version: esbuild.version },
      native: {
        name: native.name,
        version: esbuild.version,
        os: process.platform,
        cpu: process.arch,
      },
    },
    null,
    2,
  )}\n`,
);
