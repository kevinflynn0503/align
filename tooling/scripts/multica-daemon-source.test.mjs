import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { buildOrigin, loadDaemonPointer, verifyDaemonSource } from "./multica-daemon-source.mjs";

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "multica-daemon-source-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const commit = "7".repeat(40);
  const vendor = join(root, "third_party/multica", commit);
  await mkdir(join(vendor, "server/cmd/multica"), { recursive: true });
  await writeFile(
    join(root, "third_party/multica/source.json"),
    JSON.stringify({
      schemaVersion: 1,
      repository: "https://github.com/multica-ai/multica.git",
      commit,
    }),
  );
  for (const path of [
    "LICENSE",
    "NOTICE",
    "server/go.mod",
    "server/go.sum",
    "README.md",
    "CHANGES.md",
    "server/cmd/multica/main.go",
  ])
    await writeFile(join(vendor, path), path);
  const origin = await buildOrigin(await loadDaemonPointer(root));
  await writeFile(join(vendor, "ORIGIN.json"), JSON.stringify(origin));
  return { root, vendor };
}

test("the live vendored Multica daemon source matches its provenance and has no ee/", async () => {
  await verifyDaemonSource();
});

test("edited, extra or ee files are rejected", async (t) => {
  const f = await fixture(t);
  await verifyDaemonSource(f.root);
  await writeFile(join(f.vendor, "server/go.mod"), "edited");
  await assert.rejects(verifyDaemonSource(f.root), /differs/);
  await writeFile(join(f.vendor, "server/go.mod"), "server/go.mod");
  await writeFile(join(f.vendor, "server/extra.go"), "x");
  await assert.rejects(verifyDaemonSource(f.root), /Unrecorded/);
  await rm(join(f.vendor, "server/extra.go"));
  await mkdir(join(f.vendor, "server/ee"));
  await writeFile(join(f.vendor, "server/ee/ee.go"), "x");
  await assert.rejects(verifyDaemonSource(f.root), /ee/);
});
