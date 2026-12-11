import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { afterEach, expect, it } from "vitest";
import { probeRepoKind } from "./repo-kind.js";

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});
async function repo(files: string[], git: boolean) {
  const root = await mkdtemp(join(tmpdir(), "align-repo-kind-"));
  roots.push(root);
  if (git) execFileSync("git", ["init", "-q"], { cwd: root });
  for (const file of files) {
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), "x");
  }
  return root;
}

it("calls a codebase existing even though it registered no context", async () => {
  for (const git of [true, false]) {
    const root = await repo(["README.md", "src/a.ts", "src/b.ts", "package.json"], git);
    expect(await probeRepoKind(root)).toBe("existing");
  }
});

it("calls an empty or freshly initialised repository new", async () => {
  const root = await repo(
    ["README.md", "LICENSE", ".work/project.yaml", "node_modules/x/i.js"],
    true,
  );
  expect(await probeRepoKind(root)).toBe("new");
  expect(await probeRepoKind(await repo(["README.md", "a.txt"], false))).toBe("new");
});
