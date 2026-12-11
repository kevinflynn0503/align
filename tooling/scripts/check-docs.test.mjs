import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const script = fileURLToPath(new URL("./check-docs.mjs", import.meta.url));

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), "align-docs-"));
  for (const [path, source] of Object.entries(files)) {
    const absolute = join(root, path);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, source, "utf8");
  }
  return root;
}

async function check(root) {
  try {
    const { stdout } = await run(process.execPath, [script], {
      env: { ...process.env, ALIGN_CHECK_ROOT: root },
    });
    return { ok: true, output: stdout };
  } catch (error) {
    return { ok: false, output: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  }
}

test("active project documentation and local skills keep terminology and link checks", async () => {
  const root = await fixture({
    "docs/engineering/notes.md": "The Axon prototype is only a visual reference.\n",
    ".work/design.md": "Axon [missing](missing.md)\n",
    ".agents/skills/sample/SKILL.md": "Axon [missing](missing.md)\n",
    ".work/.archive/notes.md": "Axon\n",
  });
  try {
    const result = await check(root);
    assert.equal(result.ok, false);
    assert.match(result.output, /docs\/engineering\/notes\.md:1: .*Axon/);
    assert.match(result.output, /\.work\/design\.md:1: .*Axon/);
    assert.match(result.output, /\.agents\/skills\/sample\/SKILL\.md:1: .*Axon/);
    assert.match(result.output, /\.work\/design\.md: missing local link target missing.md/);
    assert.match(result.output, /SKILL\.md: missing local link target missing.md/);
    assert.match(result.output, /\.work\/\.archive\/notes\.md:1: .*Axon/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the root README is held to the canonical vocabulary", async () => {
  const root = await fixture({ "README.md": "# Align\n\nShip the MVP.\n" });
  try {
    const result = await check(root);
    assert.equal(result.ok, false);
    assert.match(result.output, /README\.md:3: .*MVP/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("workspace READMEs are held to the canonical vocabulary", async () => {
  const root = await fixture({
    "apps/desktop/README.md": "# Desktop\n\nThe Solo MVP main process forks the daemon.\n",
    "packages/ui/README.md": "# Workbench\n\nRenderer components.\n",
  });
  try {
    const result = await check(root);
    assert.equal(result.ok, false);
    assert.match(result.output, /apps\/desktop\/README\.md:3: .*MVP/);
    assert.doesNotMatch(result.output, /packages\/ui\/README\.md/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("code spans and local .agents/tasks scratch notes do not trigger broken-link errors", async () => {
  const root = await fixture({
    "README.md":
      "# Align\n\nInline example `[README](…)` and fenced code:\n```md\n[ghost](nope.md)\n```\n",
    ".agents/tasks/scratch/notes.md": "Scratch [missing](nope.md)\n",
  });
  try {
    const result = await check(root);
    assert.equal(result.ok, true, result.output);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("vendored wording and root archive contents remain intact while archive links resolve", async () => {
  const root = await fixture({
    "third_party/README.md": "# Vendored\n\nUpstream calls this an MVP.\n",
    ".archive/dated/README.md": "Axon [old link](missing.md)\n",
    "README.md": "# Align\n\n[Historical reference](.archive/dated/README.md)\n",
  });
  try {
    const result = await check(root);
    assert.equal(result.ok, true);
    assert.match(result.output, /local links and canonical terminology are clean/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
