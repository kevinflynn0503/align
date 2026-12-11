import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * The ui is written in Chinese and translated by key: `msg("中文")`
 * looks the Chinese sentence up in `lib/i18n.en.ts`. Two things rot silently
 * without a gate: a new sentence with no English (falls back to Chinese in the
 * English UI), and an English entry whose Chinese was deleted (dead weight).
 */

const root = fileURLToPath(new URL("../../packages/ui/src", import.meta.url));

function walk(dir, out = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else if (/\.tsx?$/u.test(ent.name)) out.push(p);
  }
  return out;
}

const files = walk(root).filter((f) => {
  const rel = relative(root, f).split(sep).join("/");
  return !rel.endsWith(".test.tsx") && !rel.startsWith("lib/i18n");
});
const source = files.map((f) => readFileSync(f, "utf8")).join("\n");

// The dictionary is a TS module; read its keys without compiling it.
const dictionary = readFileSync(join(root, "lib/i18n.en.ts"), "utf8");
const keys = new Set();
for (const m of dictionary.matchAll(/^\s+(?:"((?:\\.|[^"\\])*)"|([^\s"':]+)):\s/gmu)) {
  keys.add(m[1] !== undefined ? JSON.parse(`"${m[1]}"`) : m[2]);
}

const used = new Set();
for (const m of source.matchAll(/msg\(\s*"((?:\\.|[^"\\])*)"/gu)) used.add(JSON.parse(`"${m[1]}"`));

test("every sentence the ui renders through msg() has an English entry", () => {
  const missing = [...used].filter((k) => !keys.has(k)).sort();
  assert.deepEqual(missing, [], `missing from i18n.en.ts:\n${missing.join("\n")}`);
});

test("every English entry still corresponds to a sentence in the source", () => {
  const orphans = [...keys].filter((k) => {
    const quoted = JSON.stringify(k);
    return !source.includes(`msg(${quoted}`) && !source.includes(quoted);
  });
  assert.deepEqual(orphans, [], `orphans in i18n.en.ts:\n${orphans.join("\n")}`);
});

test("the dictionary is not trivially empty", () => {
  assert.ok(keys.size > 300, `only ${keys.size} entries`);
});
