#!/usr/bin/env node
// Builds the public repository from this one: every tracked file except local working data,
// committed as one fresh commit (launch-plan.md §6). Nothing is pushed.
//
//   node tooling/scripts/export-open-source.mjs <empty target dir>
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

const target = process.argv[2];
if (!target) throw new Error("usage: export-open-source.mjs <empty target dir>");
if (existsSync(target) && readdirSync(target).length) throw new Error(`${target} is not empty`);

/** Working data of this repository's own project and local history: never published. */
const PRIVATE = [
  /^\.archive\//,
  /^\.work\/(feedback|conversations|versions|results|notes|assets|understanding|feedback-proposal-generations)\//,
  /^\.work\/(space\.json|annotations\.yaml|conclusions\.yaml|backlog\.md)$/,
  /^\.work\/decisions\//,
];

const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean)
  .filter((file) => !PRIVATE.some((pattern) => pattern.test(file)))
  .filter((file) => existsSync(file));

mkdirSync(target, { recursive: true });
for (const file of files) {
  mkdirSync(join(target, dirname(file)), { recursive: true });
  // verbatimSymlinks: a relative link (vendor/CLAUDE.md -> AGENTS.md) stays relative instead of
  // becoming an absolute path into this checkout.
  cpSync(file, join(target, file), { verbatimSymlinks: true });
}
const git = (...args) => execFileSync("git", args, { cwd: target, stdio: "inherit" });
git("init", "-q", "-b", "main");
git("add", "-A");
git(
  "-c",
  "user.name=Align Contributors",
  "-c",
  "user.email=align@users.noreply.github.com",
  "commit",
  "-q",
  "-m",
  "Align: initial open-source release",
);
console.log(`${files.length} files exported to ${target}`);
