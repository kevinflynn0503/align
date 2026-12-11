import { createHash } from "node:crypto";
import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const defaultRoot = fileURLToPath(new URL("../../", import.meta.url));
const repository = "https://github.com/multica-ai/multica.git";
const additions = ["README.md", "CHANGES.md"];
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export async function loadDaemonPointer(root = defaultRoot) {
  const pointerFile = join(root, "third_party/multica/source.json");
  const pointer = JSON.parse(await readFile(pointerFile, "utf8"));
  if (
    pointer.schemaVersion !== 1 ||
    pointer.repository !== repository ||
    !/^[a-f0-9]{40}$/.test(pointer.commit ?? "")
  )
    throw new Error("Invalid Multica daemon pointer");
  return { ...pointer, vendorRoot: join(root, "third_party/multica", pointer.commit) };
}

/** All files below dir as sorted posix paths, excluding ORIGIN.json (which lists the rest). */
export async function listFiles(dir) {
  const out = [];
  const walk = async (current) => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isSymbolicLink()) throw new Error("Symlink in vendored Multica: " + full);
      if (entry.isDirectory()) await walk(full);
      else out.push(relative(dir, full).split(sep).join("/"));
    }
  };
  await walk(dir);
  return out.filter((path) => path !== "ORIGIN.json").sort();
}

export async function buildOrigin(pointer) {
  const files = [];
  const localAdditions = [];
  for (const path of await listFiles(pointer.vendorRoot)) {
    const hash = sha256(await readFile(join(pointer.vendorRoot, path)));
    if (additions.includes(path)) localAdditions.push({ path, sha256: hash });
    else files.push({ path, sourceSha256: hash, sha256: hash, modified: false });
  }
  return {
    schemaVersion: 2,
    project: "Multica",
    repository: pointer.repository,
    commit: pointer.commit,
    license:
      "Multica License (complete LICENSE file: Part I additional conditions plus incorporated Apache License 2.0 text)",
    notice: "NOTICE",
    selection: {
      description: "server Go module excluding ee/ — built as the unmodified multica daemon",
      roots: ["server"],
      excluded: ["server/ee"],
    },
    files,
    localAdditions,
  };
}

/** Verify the vendored daemon copy against ORIGIN.json: exact inventory, hashes, no ee/. */
export async function verifyDaemonSource(root = defaultRoot) {
  const pointer = await loadDaemonPointer(root);
  const origin = JSON.parse(await readFile(join(pointer.vendorRoot, "ORIGIN.json"), "utf8"));
  if (origin.commit !== pointer.commit || origin.repository !== pointer.repository)
    throw new Error("Multica daemon pointer and ORIGIN.json disagree");
  const recorded = new Map();
  for (const file of [...origin.files, ...origin.localAdditions]) {
    if (recorded.has(file.path)) throw new Error("Duplicate provenance path: " + file.path);
    recorded.set(file.path, file);
  }
  for (const file of origin.files)
    if (file.modified !== false || file.sha256 !== file.sourceSha256)
      throw new Error("Daemon source must be unmodified: " + file.path);
  for (const required of ["LICENSE", "NOTICE", "server/go.mod", "server/go.sum"])
    if (!recorded.has(required)) throw new Error("Missing provenance entry: " + required);
  const actual = await listFiles(pointer.vendorRoot);
  for (const path of actual) {
    if (path === "server/ee" || path.startsWith("server/ee/"))
      throw new Error("server/ee must not be vendored: " + path);
    if (!recorded.has(path)) throw new Error("Unrecorded file in vendored Multica: " + path);
  }
  for (const [path, file] of recorded) {
    const hash = sha256(await readFile(join(pointer.vendorRoot, path)));
    if (hash !== file.sha256) throw new Error("Multica source differs from provenance: " + path);
  }
  if (actual.length !== recorded.size) throw new Error("Vendored Multica file set differs");
  await stat(join(pointer.vendorRoot, "server/cmd/multica/main.go"));
  return { pointer, origin };
}
