// Builds Align's agent runtime (`align-runtime`) from the vendored Multica
// server source plus Align's patch set (tooling/scripts/align-runtime-source.mjs,
// third_party/multica/PATCHES.md). Source is prepared in out/align-runtime-src;
// output: out/align-runtime/{bin/align-runtime, licenses/, runtime-manifest.json}.
// `--if-missing` skips a rebuild when the binary matches the pinned commit and
// patch set (used by `dev`).
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  patchFiles,
  prepareRuntimeSource,
} from "../../../tooling/scripts/align-runtime-source.mjs";
import { sha256, verifyDaemonSource } from "../../../tooling/scripts/multica-daemon-source.mjs";

const stage = fileURLToPath(new URL("../out/align-runtime/", import.meta.url));
const sourceDir = fileURLToPath(new URL("../out/align-runtime-src/", import.meta.url));
const hostOs = { darwin: "darwin", linux: "linux", win32: "windows" }[process.platform];
const hostArch = { arm64: "arm64", x64: "amd64" }[process.arch];
const goos = process.env.GOOS ?? hostOs;
const goarch = process.env.GOARCH ?? hostArch;
if (!goos || !goarch) throw new Error(`Unsupported host: ${process.platform}/${process.arch}`);
const name = "align-runtime" + (goos === "windows" ? ".exe" : "");
const binary = join(stage, "bin", name);
const manifestFile = join(stage, "runtime-manifest.json");

const { pointer, origin } = await verifyDaemonSource();
const patches = await Promise.all(
  (await patchFiles()).map(async (file) => ({
    name: basename(file),
    sha256: sha256(await readFile(file)),
  })),
);
const exists = (path) =>
  stat(path).then(
    () => true,
    () => false,
  );

if (process.argv.includes("--if-missing") && (await exists(binary))) {
  const manifest = JSON.parse(await readFile(manifestFile, "utf8").catch(() => "{}"));
  if (
    manifest.commit === pointer.commit &&
    manifest.goos === goos &&
    manifest.goarch === goarch &&
    JSON.stringify(manifest.patches) === JSON.stringify(patches)
  ) {
    console.log("align-runtime up to date:", binary);
    process.exit(0);
  }
}

await rm(stage, { recursive: true, force: true });
await mkdir(join(stage, "bin"), { recursive: true });
await mkdir(join(stage, "licenses"), { recursive: true });

const prepared = await prepareRuntimeSource(sourceDir);
const env = { ...process.env, CGO_ENABLED: "0", GOOS: goos, GOARCH: goarch };
execFileSync(
  "go",
  ["build", "-trimpath", "-buildvcs=false", "-ldflags", "-s -w", "-o", binary, "./cmd/multica"],
  { cwd: join(sourceDir, "server"), env, stdio: "inherit" },
);

for (const file of ["LICENSE", "NOTICE", "ORIGIN.json", "CHANGES.md"])
  await cp(join(pointer.vendorRoot, file), join(stage, "licenses", "Multica-" + file));
const patchRecord = fileURLToPath(
  new URL("../../../third_party/multica/PATCHES.md", import.meta.url),
);
await cp(patchRecord, join(stage, "licenses", "Multica-PATCHES.md"));
await writeFile(
  join(stage, "licenses", "README.md"),
  "# align-runtime\n\nThe `align-runtime` binary is built from Multica (" +
    origin.repository +
    " at commit " +
    origin.commit +
    ", server/ee excluded) with the modifications listed in Multica-PATCHES.md, and is governed by the Multica License included here.\n",
);
await writeFile(
  manifestFile,
  JSON.stringify(
    {
      name: "align-runtime",
      binary: name,
      goos,
      goarch,
      commit: origin.commit,
      repository: origin.repository,
      patches,
      renamedFiles: prepared.renamed.length,
      sha256: sha256(await readFile(binary)),
      goVersion: execFileSync("go", ["version"], { encoding: "utf8" }).trim(),
    },
    null,
    2,
  ) + "\n",
);
console.log(`Built align-runtime ${goos}/${goarch}: ${binary}`);
