import { readFile, readdir } from "node:fs/promises";
import { extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Tests point the scan at a fixture tree; everything else scans the repository.
const root = process.env.ALIGN_CHECK_ROOT
  ? resolve(process.env.ALIGN_CHECK_ROOT)
  : fileURLToPath(new URL("../..", import.meta.url));
const archiveRoot = join(root, ".archive");
const sourceExtensions = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const ignoredDirectories = new Set([
  ".align-worktrees",
  ".git",
  ".turbo",
  "coverage",
  "dist",
  "node_modules",
  "out",
  "release",
  "target",
  "third_party",
]);

/*
 * The dependency direction of docs/product/29 §2.4 and §4: the renderer
 * (ui) knows only the Host interface; both Host implementations know
 * only the interface; nothing under packages/ knows the Electron shell. The
 * `align` CLI is a Host client (32 §3) and shares the supervisor with the app.
 */
const allowedPackageImports = new Map([
  ["contracts", new Set()],
  ["plugin-kernel", new Set(["contracts"])],
  ["cli", new Set(["contracts", "real-host"])],
  ["mock", new Set(["contracts", "plugin-kernel"])],
  ["real-host", new Set(["contracts", "plugin-kernel"])],
  ["ui", new Set(["contracts", "mock", "plugin-kernel"])],
]);

// The real Host runs in the Electron main process; the renderer reaches it
// only through the IPC bridge that implements the Host interface.
const rendererForbidden = new Set(["electron", "@align/real-host"]);

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (ignoredDirectories.has(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory() && path === archiveRoot) continue;
    if (entry.isDirectory()) files.push(...(await walk(path)));
    else if (sourceExtensions.has(extname(entry.name))) files.push(path);
  }
  return files;
}

function importsOf(source) {
  const imports = [];
  const pattern =
    /(?:import|export)\s+(?:type\s+)?(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;
  for (const match of source.matchAll(pattern)) {
    imports.push(match[1] ?? match[2] ?? match[3]);
  }
  return imports.filter(Boolean);
}

function workspacePackage(specifier) {
  const match = /^@align\/([^/]+)(\/.+)?$/.exec(specifier);
  return match ? { name: match[1], deepPath: match[2] } : undefined;
}

// A subpath a package declares in `exports` (e.g. `./foundation.css`) is part
// of its public surface; only undeclared paths into a package are "deep".
async function declaredExports(group, name) {
  try {
    const manifest = JSON.parse(await readFile(join(root, group, name, "package.json"), "utf8"));
    const exportsField = manifest.exports;
    return new Set(
      typeof exportsField === "object" && exportsField ? Object.keys(exportsField) : [],
    );
  } catch {
    return new Set();
  }
}

const publicSubpaths = new Map();
for (const group of ["packages", "apps"]) {
  let entries = [];
  try {
    entries = await readdir(join(root, group), { withFileTypes: true });
  } catch {
    continue;
  }
  for (const entry of entries) {
    if (entry.isDirectory())
      publicSubpaths.set(entry.name, await declaredExports(group, entry.name));
  }
}

/*
 * Bounded contexts inside the Host (docs/product/36 §10.1). Each directory of
 * `packages/real-host/src` is one context; a relative import may only point
 * downward: runtime / work / workspace know nothing of each other except
 * workspace → work; daemon (the agent runtime's server) implements runtime;
 * coordination joins runtime, work and workspace; platform assembles them.
 * Tests and fixtures are exempt: an integration test may drive the whole Host.
 */
const hostContexts = new Map([
  ["runtime", new Set()],
  ["daemon", new Set(["runtime"])],
  ["work", new Set()],
  ["preview", new Set(["runtime", "work", "workspace"])],
  ["plugins", new Set(["work", "preview"])],
  ["workspace", new Set(["work"])],
  ["coordination", new Set(["runtime", "work", "workspace", "plugins"])],
  [
    "platform",
    new Set(["runtime", "daemon", "work", "workspace", "coordination", "preview", "plugins"]),
  ],
]);
const hostSrc = "packages/real-host/src/";

function contextOf(normalized) {
  if (!normalized.startsWith(hostSrc)) return undefined;
  const rest = normalized.slice(hostSrc.length);
  const dir = rest.includes("/") ? rest.slice(0, rest.indexOf("/")) : undefined;
  return dir && hostContexts.has(dir) ? dir : undefined;
}

const files = await walk(root);
const errors = [];

for (const file of files) {
  const normalized = relative(root, file).split(sep).join("/");
  const source = await readFile(file, "utf8");
  const imports = importsOf(source);
  const packageMatch = /^packages\/([^/]+)\//.exec(normalized);
  const appMatch = /^apps\/([^/]+)\//.exec(normalized);
  // packages/ui ships into the renderer process, so it owes the same
  // import ban as the desktop renderer entry. Its scripts/ directory is build tooling.
  const isRenderer =
    normalized.startsWith("apps/desktop/src/renderer/") ||
    normalized.startsWith("packages/ui/src/");
  const isTest = /\.test\.[cm]?[jt]sx?$/u.test(normalized);

  /*
   * The renderer reaches the filesystem only through the Electron bridge.
   * The import ban below catches `node:fs`, but `showDirectoryPicker` is a
   * browser global with no import to inspect, so it is named here rather
   * than left to a test that reads source text.
   */
  if (isRenderer && !isTest && /\bshowDirectoryPicker\s*\(/u.test(source)) {
    errors.push(
      `${normalized}: renderer must reach the filesystem through the bridge, not showDirectoryPicker`,
    );
  }

  const fromContext = contextOf(normalized);
  const isFixture = /\.fixture\.[cm]?[jt]sx?$/u.test(normalized);

  for (const specifier of imports) {
    const workspace = workspacePackage(specifier);

    if (fromContext && !isTest && !isFixture && specifier.startsWith(".")) {
      const targetPath = relative(root, resolve(file, "..", specifier))
        .split(sep)
        .join("/");
      const toContext = contextOf(targetPath);
      if (toContext && toContext !== fromContext && !hostContexts.get(fromContext).has(toContext)) {
        errors.push(
          `${normalized}: context ${fromContext} may not import ${toContext} (${specifier})`,
        );
      }
    }
    if (workspace?.deepPath && !publicSubpaths.get(workspace.name)?.has(`.${workspace.deepPath}`)) {
      errors.push(`${normalized}: deep workspace import is forbidden: ${specifier}`);
    }

    if (packageMatch && workspace) {
      const owner = packageMatch[1];
      const allowed = allowedPackageImports.get(owner);
      if (allowed && workspace.name !== owner && !allowed.has(workspace.name)) {
        errors.push(`${normalized}: ${owner} may not import ${specifier}`);
      }
    }

    if (
      packageMatch &&
      specifier.startsWith(".") &&
      relative(root, resolve(file, "..", specifier))
        .split(sep)
        .join("/")
        .startsWith("apps/")
    ) {
      errors.push(`${normalized}: packages may not import apps`);
    }

    if (appMatch && specifier.startsWith("@align/") && workspace?.name === appMatch[1]) {
      errors.push(`${normalized}: app/package name collision import is ambiguous: ${specifier}`);
    }

    if (
      isRenderer &&
      (specifier.startsWith("node:") ||
        rendererForbidden.has(specifier) ||
        ["fs", "child_process", "net", "tls", "worker_threads"].includes(specifier))
    ) {
      errors.push(`${normalized}: renderer-forbidden import: ${specifier}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Architecture check failed with ${errors.length} violation(s):`);
  for (const error of errors) console.error(`- ${error}`);
  process.exitCode = 1;
} else {
  console.log(`Architecture check passed (${files.length} source files scanned).`);
}
