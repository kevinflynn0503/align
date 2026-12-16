import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = fileURLToPath(new URL("../..", import.meta.url));

function read(path) {
  return readFileSync(join(repositoryRoot, path), "utf8");
}

function manifest(path) {
  return JSON.parse(read(path));
}

// pnpm-workspace.yaml is read as text so this gate needs no YAML dependency of
// its own; every key it inspects is a top-level scalar or a two-space entry.
function workspaceScalar(key) {
  const match = read("pnpm-workspace.yaml").match(new RegExp(`^${key}: (.+)$`, "mu"));
  return match ? match[1].trim() : null;
}

function workspaceBlock(key) {
  const lines = read("pnpm-workspace.yaml").split("\n");
  const start = lines.indexOf(`${key}:`);
  if (start === -1) return [];
  const block = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === "" || line.startsWith("#")) continue;
    if (!line.startsWith("  ")) break;
    block.push(line);
  }
  return block;
}

function catalogEntries() {
  return workspaceBlock("catalog").map((line) =>
    line.slice(0, line.indexOf(":")).trim().replaceAll('"', ""),
  );
}

function workspaceManifestPaths() {
  const paths = ["package.json"];
  for (const group of ["apps", "packages"]) {
    for (const entry of readdirSync(join(repositoryRoot, group), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const path = `${group}/${entry.name}/package.json`;
      if (existsSync(join(repositoryRoot, path))) paths.push(path);
    }
  }
  return paths;
}

const ci = read(".github/workflows/ci.yml");

test("the Node and pnpm pins agree everywhere they are stated", () => {
  const root = manifest("package.json");
  // Widening this range is a decision, not a patch: it also has to move
  // .node-version, volta, the CI workflow, and section 3.3 of
  // docs/engineering/build-and-reuse.md.
  assert.equal(root.engines.node, ">=24.18.0 <25");
  assert.equal(root.volta.node, "24.18.0");
  assert.equal(read(".node-version").trim(), "24.18.0");
  assert.equal(root.engines.pnpm, "11.17.0");
  assert.equal(root.packageManager, "pnpm@11.17.0");
  assert.equal(root.volta.pnpm, "11.17.0");

  assert.match(ci, /node-version: 24\.18\.0/u, "ci.yml must pin the supported Node");
  assert.match(ci, /version: 11\.17\.0/u, "ci.yml must pin the supported pnpm");
  assert.match(ci, /cache: pnpm/u, "ci.yml must cache the pnpm store");
});

test("dependency-safety settings live where pnpm reads them", () => {
  // pnpm 11 ignores .npmrc: all four settings read back as undefined there.
  assert.equal(existsSync(join(repositoryRoot, ".npmrc")), false);
  assert.equal(workspaceScalar("engineStrict"), "true");
  assert.equal(workspaceScalar("saveExact"), "true");
  assert.equal(workspaceScalar("strictPeerDependencies"), "true");
  assert.equal(workspaceScalar("autoInstallPeers"), "false");
});

test("the lockfile proves auto-installed peers are off", () => {
  const settings = read("pnpm-lock.yaml").split("\ncatalogs:")[0];
  assert.match(settings, /^settings:$/mu);
  assert.match(settings, /^ {2}autoInstallPeers: false$/mu);
});

test("every catalog entry has at least one workspace consumer", () => {
  const consumed = new Set();
  for (const path of workspaceManifestPaths()) {
    const parsed = manifest(path);
    for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
      for (const [name, version] of Object.entries(parsed[section] ?? {})) {
        if (version === "catalog:") consumed.add(name);
      }
    }
  }
  const orphans = catalogEntries().filter((name) => !consumed.has(name));
  assert.deepEqual(orphans, [], "a catalog entry with no importer is removed, not kept as intent");
});

test("CI verifies PRs targeting main and main pushes without duplicate topic-branch builds", () => {
  const triggers = ci.match(/^on:\n((?:[ ].*\n)+)/mu)?.[1] ?? "";
  for (const event of ["push", "pull_request"]) {
    const block = triggers.match(new RegExp(`^  ${event}:\\n((?:    .*\\n)+)`, "mu"))?.[1];
    assert.equal(block?.trim(), "branches: [main]", event);
  }
  assert.match(triggers, /^  workflow_dispatch:$/mu);
  assert.doesNotMatch(triggers, /^  pull_request_target:/mu);
  assert.match(ci, /- run: pnpm e2e$/mu);
  assert.match(ci, /- run: pnpm install --frozen-lockfile$/mu);
  assert.match(ci, /- run: pnpm verify$/mu);
  assert.match(ci, /runs-on: macos-/u, "the desktop build needs a real Electron");
});

test("no workflow drives a real provider CLI", () => {
  // The provider CLIs need credentials; on a runner they would either fail
  // for want of them or spend real tokens on every push.
  for (const name of readdirSync(join(repositoryRoot, ".github/workflows"))) {
    const source = read(`.github/workflows/${name}`);
    assert.doesNotMatch(
      source,
      /^ *- run: .*\b(?:codex|claude|opencode)\b/mu,
      `${name} must not run a provider CLI`,
    );
  }
});
