import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  mapGoStrings,
  NOTICE_LINE,
  patchFiles,
  prepareRuntimeSource,
  renameLiteral,
} from "./align-runtime-source.mjs";

test("the patch set applies to the vendored Multica tree and leaves no product name in a literal", async (t) => {
  const dest = await mkdtemp(join(tmpdir(), "align-runtime-src-"));
  t.after(() => rm(dest, { recursive: true, force: true }));
  const result = await prepareRuntimeSource(dest);
  assert.equal(result.patches.length, (await patchFiles()).length);
  assert.ok(result.patches.length > 0);

  const leftovers = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".go") && !entry.name.endsWith("_test.go")) {
        const text = await readFile(full, "utf8");
        mapGoStrings(text, (body) => {
          const bare = body.replace(/github\.com\/multica-ai\/multica|multica-ai/g, "");
          if (/multica/i.test(bare) && !/^\w+:"/.test(body)) leftovers.push(`${full}: ${body}`);
          return body;
        });
      }
    }
  };
  await walk(join(dest, "server"));
  assert.deepEqual(leftovers, []);

  for (const file of result.renamed)
    assert.ok((await readFile(file, "utf8")).startsWith(NOTICE_LINE), file);
  const worktree = await readFile(
    join(dest, "server/internal/daemon/execenv/local_worktree.go"),
    "utf8",
  );
  assert.match(worktree, /"refs\/align\/local-state\/"/);
  assert.match(worktree, /"align: changes the agent left uncommitted/);
  const config = await readFile(join(dest, "server/internal/cli/config.go"), "utf8");
  assert.match(config, /RuntimeHomeEnv = "ALIGN_RUNTIME_HOME"/);
});

test("the rename touches string contents only, never code, comments, tags or the module path", () => {
  const source = [
    "// multica: a comment",
    'import "github.com/multica-ai/multica/server/internal/cli"',
    'type T struct { Token string `json:"multica_token"` }',
    'var multicaName = "MULTICA_TOKEN for multica and Multica"',
    "var r = '\"'",
    'var refs = "refs/multica/x"',
  ].join("\n");
  const out = mapGoStrings(source, (body) => renameLiteral(body));
  assert.equal(
    out,
    [
      "// multica: a comment",
      'import "github.com/multica-ai/multica/server/internal/cli"',
      'type T struct { Token string `json:"multica_token"` }',
      'var multicaName = "ALIGN_RUNTIME_TOKEN for align-runtime and Align"',
      "var r = '\"'",
      'var refs = "refs/align/x"',
    ].join("\n"),
  );
});
