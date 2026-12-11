import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const script = fileURLToPath(new URL("./check-architecture.mjs", import.meta.url));

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), "align-architecture-"));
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

async function withFixture(files, assertion) {
  const root = await fixture(files);
  try {
    await assertion(await check(root));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("the ui obeys the renderer import ban", () =>
  withFixture(
    {
      "packages/ui/src/widget.tsx":
        'import { readFileSync } from "node:fs";\nexport const read = readFileSync;\n',
    },
    (result) => {
      assert.equal(result.ok, false);
      assert.match(
        result.output,
        /packages\/ui\/src\/widget\.tsx: renderer-forbidden import: node:fs/,
      );
    },
  ));

test("the renderer may not reach the real Host directly", () =>
  withFixture(
    {
      "apps/desktop/src/renderer/main.tsx":
        'import { RealHost } from "@align/real-host";\nexport const host = RealHost;\n',
    },
    (result) => {
      assert.equal(result.ok, false);
      assert.match(result.output, /renderer-forbidden import: @align\/real-host/);
    },
  ));

test("the renderer may not open directories through the browser picker", () =>
  withFixture(
    {
      "packages/ui/src/first-run.tsx":
        "export async function pick() {\n  return showDirectoryPicker();\n}\n",
    },
    (result) => {
      assert.equal(result.ok, false);
      assert.match(result.output, /not showDirectoryPicker/);
    },
  ));

test("host implementations depend only on the Host interface", () =>
  withFixture(
    {
      "packages/real-host/src/index.ts":
        'import { MockHost } from "@align/mock";\nexport const h = MockHost;\n',
    },
    (result) => {
      assert.equal(result.ok, false);
      assert.match(result.output, /real-host may not import @align\/mock/);
    },
  ));

test("a subpath a package declares in exports is not a deep import", () =>
  withFixture(
    {
      "packages/ui/package.json": JSON.stringify({
        name: "@align/ui",
        exports: { ".": "./dist/index.js", "./foundation.css": "./dist/foundation.css" },
      }),
      // Assembled so this file's own scan does not read the fixture as imports.
      "apps/desktop/src/renderer/main.tsx": ["foundation.css", "src/store"]
        .map((subpath) => ["import ", `"@align/ui/${subpath}"`, ";\n"].join(""))
        .join(""),
    },
    (result) => {
      assert.equal(result.ok, false);
      assert.doesNotMatch(result.output, /forbidden: @align\/ui\/foundation\.css/);
      assert.match(result.output, /deep workspace import is forbidden: @align\/ui\/src\/store/);
    },
  ));

test("ui build tooling outside src keeps its Node access", () =>
  withFixture(
    {
      "packages/ui/scripts/copy-css.mjs":
        'import { cp } from "node:fs/promises";\nawait cp("a", "b");\n',
      "packages/ui/src/widget.tsx":
        'import type { Host } from "@align/contracts";\nexport type H = Host;\n',
    },
    (result) => {
      assert.equal(result.ok, true);
      assert.match(result.output, /Architecture check passed/);
    },
  ));
