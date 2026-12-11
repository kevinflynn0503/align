import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const script = fileURLToPath(new URL("./check-ui-rules.mjs", import.meta.url));
const src = "packages/ui/src";

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), "align-ui-rules-"));
  for (const [path, source] of Object.entries(files)) {
    const absolute = join(root, src, path);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, source, "utf8");
  }
  return root;
}

async function check(files) {
  const root = await fixture(files);
  try {
    const { stdout } = await run(process.execPath, [script], {
      env: { ...process.env, ALIGN_CHECK_ROOT: root },
    });
    return { ok: true, output: stdout };
  } catch (error) {
    return { ok: false, output: `${error.stdout ?? ""}${error.stderr ?? ""}` };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("a shadow utility, a Mantine shadow prop and a shadow token are all reported", async () => {
  const result = await check({
    "components/card.tsx": '<div className="rounded-xl bg-panel shadow-card" />\n',
    "components/menu.tsx": '<Menu shadow="lg" />\n',
    "styles.css": "  --shadow-panel: 0 20px 44px rgb(0 0 0 / 8%);\n",
  });
  assert.equal(result.ok, false);
  assert.match(result.output, /components\/card\.tsx:1: V1/u);
  assert.match(result.output, /components\/menu\.tsx:1: V1/u);
  assert.match(result.output, /styles\.css:1: V1/u);
});

test("hover displacement and hover scaling are reported", async () => {
  const result = await check({
    "screens/board.tsx": '<article className="hover:-translate-y-px hover:bg-hover" />\n',
    "screens/canvas.tsx": "<motion.div whileHover={{ scale: 1.04 }} />\n",
  });
  assert.equal(result.ok, false);
  assert.match(result.output, /screens\/board\.tsx:1: V2/u);
  assert.match(result.output, /screens\/canvas\.tsx:1: V2/u);
});

test("a ring or a blur standing in for a border is reported", async () => {
  const result = await check({
    "app.tsx": '<div className="ring-2 ring-purple" />\n',
    "styles.css": ".mantine-Modal-overlay {\n  backdrop-filter: blur(2px);\n}\n",
  });
  assert.equal(result.ok, false);
  assert.match(result.output, /app\.tsx:1: V4/u);
  assert.match(result.output, /styles\.css:2: V4/u);
});

test("a line may waive one rule and stay held to the others", async () => {
  const result = await check({
    "components/traffic.tsx": [
      '<span className="shadow-[inset_0_0_0_.5px_black]" /> // ui-rules-allow V1',
      '<span className="hover:scale-105" /> // ui-rules-allow V1',
    ].join("\n"),
  });
  assert.equal(result.ok, false);
  assert.doesNotMatch(result.output, /traffic\.tsx:1/u);
  assert.match(result.output, /traffic\.tsx:2: V2/u);
});

test("a 2px leading edge on a row is reported, and a quote bar may waive it", async () => {
  const result = await check({
    "components/layout.tsx": '<div className="border-l-2 border-l-purple bg-purple-bg" />\n',
    "components/markdown.tsx":
      '<blockquote className="border-l-2 border-line-2" /> // ui-rules-allow V7\n',
  });
  assert.equal(result.ok, false);
  assert.match(result.output, /components\/layout\.tsx:1: V7/u);
  assert.doesNotMatch(result.output, /markdown\.tsx/u);
});

test("a cap a screen would lose by accident is reported against the file that owns it", async () => {
  const lost = await check({
    "screens/channel/work-tree.tsx": '<span className="break-words font-semibold">{title}</span>\n',
  });
  assert.equal(lost.ok, false);
  assert.match(lost.output, /screens\/channel\/work-tree\.tsx: lost \\btruncate\\b/u);

  const held = await check({
    "screens/channel/work-tree.tsx": '<span className="min-w-0 flex-1 truncate">{title}</span>\n',
  });
  assert.equal(held.ok, true);
});

test("token borders, shadow-none and untouched file types pass", async () => {
  const result = await check({
    "components/surface.tsx": '<div className="rounded-xl border border-line-1 bg-panel" />\n',
    "theme.ts": 'Menu: { defaultProps: { shadow: "none" } },\n',
    "styles.css":
      ".mantine-Menu-dropdown {\n  box-shadow: none;\n  border: 1px solid var(--line-2);\n}\n",
    "notes.md": "The board card used to carry shadow-card and hover:-translate-y-px.\n",
  });
  assert.equal(result.ok, true);
  assert.match(result.output, /no shadow, no hover shift, one border/u);
});

test("a sidebar that writes its own action visibility is reported", async () => {
  const result = await check({
    "components/sidebar.tsx": '<button className="opacity-0 group-hover/proj:opacity-100" />\n',
  });
  assert.equal(result.ok, false);
  assert.match(result.output, /components\/sidebar\.tsx:1: V8/u);
});

test("an icon-only button without a tooltip is reported, one that names itself passes", async () => {
  const bare = await check({
    "screens/list.tsx":
      'export const A = () => (\n  <div>\n    <button type="button" aria-label="删除" onClick={() => 1}>\n      <IconTrash size={13} />\n    </button>\n    <ActionIcon>\n      <IconPlus />\n    </ActionIcon>\n  </div>\n);\n',
  });
  assert.equal(bare.ok, false);
  assert.match(bare.output, /screens\/list\.tsx:3: V9/u);
  assert.match(bare.output, /screens\/list\.tsx:6: V9/u);

  const named = await check({
    "screens/list.tsx":
      'export const A = () => (\n  <div>\n    <Tooltip label="删除">\n      <button type="button" onClick={() => 1}>\n        <IconTrash />\n      </button>\n    </Tooltip>\n    <button type="button">删除</button>\n    <IconButton label="刷新"><IconPlus /></IconButton>\n  </div>\n);\n',
  });
  assert.equal(named.ok, true);
});
