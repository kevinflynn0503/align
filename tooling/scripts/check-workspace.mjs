import { access, readFile, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("../..", import.meta.url);
const deployableRoots = ["apps", "packages"];
const errors = [];

async function exists(path) {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

for (const group of deployableRoots) {
  const directory = join(root.pathname, group);
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const packagePath = join(directory, entry.name, "package.json");
    if (!(await exists(packagePath))) continue;
    const manifest = JSON.parse(await readFile(packagePath, "utf8"));
    const label = relative(root.pathname, packagePath);

    if (!manifest.name?.startsWith("@align/")) {
      errors.push(`${label}: package name must use @align scope`);
    }
    if (manifest.private !== true) {
      errors.push(`${label}: workspace packages/apps must remain private for the MVP`);
    }

    if (group === "packages") {
      if (!manifest.exports) errors.push(`${label}: package must declare exports`);
      const serializedExports = JSON.stringify(manifest.exports ?? {});
      if (serializedExports.includes("/src/") || serializedExports.includes("./src")) {
        errors.push(`${label}: exports must point to dist, never src`);
      }
    }

    for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
      for (const [dependency, version] of Object.entries(manifest[section] ?? {})) {
        if (
          typeof version === "string" &&
          !version.startsWith("workspace:") &&
          !version.startsWith("catalog:") &&
          /^[~^*]|x$/i.test(version)
        ) {
          errors.push(`${label}: ${section}.${dependency} must be exact, catalog:, or workspace:`);
        }
      }
    }
  }
}

// Runtime data lives outside the repository (~/.align). The directory
// names below are refused anywhere in the tree, except that a `src/` tree may
// legitimately contain a `runtime` module (docs/product/32 §14: the Agent
// runtimes live in `packages/real-host/src/runtime/`).
const forbiddenRuntimePatterns = [
  /\.sqlite(?:3)?(?:-wal|-shm)?$/i,
  /\.db(?:-wal|-shm)?$/i,
  /(?:^|\/)(?:logs|runs|backups|\.data)(?:\/|$)/,
];

// The rule is about state a running product wrote into the checkout, so a
// package's own sources are exempt: `packages/real-host/src/runtime/` is the
// Agent runtime code of docs/product/32 §5, not a Run directory.
const sourceTree = /(?:^|\/)src(?:\/|$)/;

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    if (
      [".git", ".align-worktrees", "node_modules", ".turbo", "dist", "out", "target"].includes(
        entry.name,
      )
    ) {
      continue;
    }
    const path = join(directory, entry.name);
    const normalized = relative(root.pathname, path).replaceAll("\\", "/");
    if (entry.isDirectory() && normalized === ".archive") continue;
    const acceptanceSource = /^tooling\/acceptance\/runtime(?:\/|$)/.test(normalized);
    const misplacedRuntime = /(?:^|\/)runtime(?:\/|$)/.test(normalized) && !acceptanceSource;
    if (
      !sourceTree.test(normalized) &&
      (forbiddenRuntimePatterns.some((p) => p.test(normalized)) || misplacedRuntime)
    ) {
      errors.push(`${normalized}: runtime/user data must not exist in the repository`);
    }
    if (entry.isDirectory()) await walk(path);
  }
}

await walk(root.pathname);

if (errors.length > 0) {
  console.error(`Workspace check failed with ${errors.length} violation(s):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log("Workspace package/export/runtime-data checks passed.");
}
