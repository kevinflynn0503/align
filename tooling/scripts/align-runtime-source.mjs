// Prepares the source Align's agent runtime is built from: a copy of the
// vendored Multica server tree (third_party/multica/<commit>/server, which
// stays byte-identical), the patches in third_party/multica/patches applied in
// order, then a deterministic rename of product-name strings inside Go string
// literals. Every step fails loudly when upstream no longer matches.
// What each step changes and why: third_party/multica/PATCHES.md.
import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDaemonPointer } from "./multica-daemon-source.mjs";

const defaultRoot = fileURLToPath(new URL("../../", import.meta.url));
export const NOTICE_LINE = "// Modified by Align: see third_party/multica/PATCHES.md.";

/*
 * Applied to the text of every string literal in non-test Go files, in order.
 * The upstream module path and GitHub organisation are protected first. Each rule must
 * match at least once, so a rule that upstream made obsolete is noticed.
 */
const PROTECT = [/github\.com\/multica-ai\/multica/g, /multica-ai/g];
export const RULES = [
  // Upstream's hosted service and telemetry hosts: Align never contacts them (the Host always
  // passes its own --server-url, auto-update is off), so they become a reserved, unresolvable name.
  [/(?:[a-z0-9-]+\.)*multica\.ai/g, "align.invalid"],
  [/MULTICA_/g, "ALIGN_RUNTIME_"],
  [/MULTICA-RUNTIME/g, "ALIGN-RUNTIME"],
  [/refs\/multica\//g, "refs/align/"],
  [/^multica: /g, "align: "],
  [/\.multica/g, ".align-runtime"],
  [/__multica_/g, "__align_"],
  [/multica-/g, "align-"],
  [/-multica/g, "-align"],
  [/Multica/g, "Align"],
  [/MULTICA/g, "ALIGN_RUNTIME"],
  [/multica/g, "align-runtime"],
];

/** Calls `edit` on the content of each string literal of Go source `text`. */
export function mapGoStrings(text, edit) {
  let out = "";
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    const next = text[i + 1];
    if (c === "/" && next === "/") {
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? n : end;
      out += text.slice(i, stop);
      i = stop;
    } else if (c === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? n : end + 2;
      out += text.slice(i, stop);
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      const body = text.slice(i + 1, j);
      out += c + (c === '"' ? edit(body) : body) + c;
      i = j + 1;
    } else if (c === "`") {
      const end = text.indexOf("`", i + 1);
      const body = text.slice(i + 1, end);
      // Struct tags (`json:"…"`) are wire formats, never product text.
      out += "`" + (/^\w+:"/.test(body) ? body : edit(body)) + "`";
      i = end + 1;
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

/** The rename for one literal; `hits` counts matches per rule. */
export function renameLiteral(body, hits = new Map()) {
  const saved = [];
  let text = body;
  for (const pattern of PROTECT)
    text = text.replace(pattern, (m) => `\uE000${saved.push(m) - 1}\uE000`);
  for (const [pattern, replacement] of RULES)
    text = text.replace(pattern, () => {
      hits.set(pattern.source, (hits.get(pattern.source) ?? 0) + 1);
      return replacement;
    });
  return text.replace(/\uE000(\d+)\uE000/g, (_, k) => saved[Number(k)]);
}

async function goFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await goFiles(full)));
    else if (entry.name.endsWith(".go") && !entry.name.endsWith("_test.go")) out.push(full);
  }
  return out;
}

export async function patchFiles(root = defaultRoot) {
  const dir = join(root, "third_party/multica/patches");
  return (await readdir(dir))
    .filter((name) => name.endsWith(".patch"))
    .sort()
    .map((name) => join(dir, name));
}

/** Copies, patches and renames into `dest` (replaced); returns what changed. */
export async function prepareRuntimeSource(dest, root = defaultRoot) {
  const pointer = await loadDaemonPointer(root);
  await rm(dest, { recursive: true, force: true });
  await mkdir(dest, { recursive: true });
  await cp(join(pointer.vendorRoot, "server"), join(dest, "server"), { recursive: true });
  const patches = await patchFiles(root);
  for (const patch of patches) {
    // Run outside any repository: the build dir sits inside Align's checkout,
    // where `git apply` would silently skip the paths. Every file must report.
    const result = spawnSync(
      "git",
      ["apply", "--verbose", "--whitespace=nowarn", "--unsafe-paths", patch],
      {
        cwd: dest,
        env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(dest) },
        encoding: "utf8",
      },
    );
    const expected = (await readFile(patch, "utf8")).match(/^diff --git /gm)?.length ?? 0;
    const applied = (result.stderr ?? "").match(/^Applied patch .* cleanly\.$/gm)?.length ?? 0;
    if (result.status !== 0 || applied !== expected)
      throw new Error(
        `Patch ${patch} no longer applies (${applied}/${expected} files):\n${result.stderr}`,
      );
  }
  const hits = new Map();
  const renamed = [];
  for (const file of await goFiles(join(dest, "server"))) {
    const text = await readFile(file, "utf8");
    const next = mapGoStrings(text, (body) => renameLiteral(body, hits));
    if (next === text) continue;
    renamed.push(file);
    await writeFile(
      file,
      text.startsWith("// Modified by Align") ? next : `${NOTICE_LINE}\n\n${next}`,
    );
  }
  for (const [pattern] of RULES)
    if (!hits.get(pattern.source))
      throw new Error(`Runtime rename rule /${pattern.source}/ no longer matches upstream`);
  return { commit: pointer.commit, patches, renamed };
}
