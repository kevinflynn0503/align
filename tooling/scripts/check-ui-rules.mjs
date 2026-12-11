import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * The three visual rules of docs/product/32 §12.2 that a regular expression can
 * decide: no shadow (V1), no hover displacement (V2), one kind of border (V4).
 * V3 (one row height), V5 (truncate) and V6 (chips never wrap) are properties of
 * the rendered layout, not of the source text, and are held by the primitives.
 *
 * A line that must break a rule says so where it breaks it, with a trailing
 * `ui-rules-allow V1` comment (`//` in TypeScript, a block comment in CSS).
 *
 * Below the rules is a second, smaller list: the caps a screen would lose by
 * accident. A cap is a fact about one file — the board card clamps its title,
 * an id shown in details cannot wrap — so it is checked as "this file must still
 * say this", which is the one thing a scanner can hold that a headless render
 * cannot (29 §5.5 rule 1 keeps class names out of the tests).
 */

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
// Tests point the scan at a fixture tree; everything else scans the repository.
const repositoryRoot = process.env.ALIGN_CHECK_ROOT
  ? resolve(process.env.ALIGN_CHECK_ROOT)
  : resolve(scriptDirectory, "../..");
const scanRoot = join(repositoryRoot, "packages/ui/src");

const scannedExtensions = new Set([".tsx", ".ts", ".css"]);
const ignoredDirectories = new Set([".align-worktrees", ".turbo", "dist", "node_modules", "out"]);

const rules = [
  {
    id: "V1",
    guidance: "No shadow. Use a 1px --line-2 border on --panel.",
    patterns: [
      /\bshadow-(?!none\b)[\w[\]()\-/.,_%]+/u,
      /drop-shadow-/u,
      /--shadow-/u,
      /\bshadow=/u,
    ],
  },
  {
    id: "V2",
    guidance: "No hover displacement or scaling. Hover changes --hover or the border.",
    patterns: [
      /hover:-translate/u,
      /hover:translate/u,
      /hover:scale/u,
      /whileHover=\{\{[^}]*(y|x|scale)/u,
    ],
  },
  {
    id: "V4",
    guidance: "One kind of border. Use border-line-1 / border-line-2, never a ring or a blur.",
    patterns: [/shadow-\[0_0_0_1px/u, /\bring-(?!0\b)\d/u, /backdrop-filter/u, /backdrop-blur/u],
  },
  {
    id: "V7",
    guidance:
      "Selection is a tinted background only. A 2px leading edge is decoration, and the ring is what keyboard focus means.",
    patterns: [/\bborder-l-2\b/u, /\bborder-l-\[2px\]/u],
  },
];

/**
 * One cap per line: the file that owns it, the shape it must keep, and what
 * breaks when it goes. Checked only where the file exists, so the fixture tree
 * a test points at stays small; a file that has been renamed away under the
 * repository root is a violation of its own.
 */
const caps = [
  {
    file: "screens/channel/work-tree.tsx",
    must: /\btruncate\b/u,
    guidance:
      "A channel work-tree row truncates its title on one line so one long title never breaks row height.",
  },
  {
    file: "components/primitives.tsx",
    must: /w-\[\d+px\][^"]*truncate[^"]*font-mono/u,
    guidance: "MonoId is one width, truncated and mono — it is what keeps a long id on one line.",
  },
];

/**
 * Lists that own a rule must not restate it. A trailing action's visibility
 * (hover, focus, open menu, touch) lives in `row-actions.tsx`; a list written
 * with its own `group-hover:` or `opacity-0` is a second copy of it.
 */
const primitiveOnly = [
  {
    id: "V8",
    files: ["components/sidebar.tsx", "components/deletable.tsx"],
    patterns: [
      /\bgroup-hover\b/u,
      /\bgroup-focus-within\b/u,
      /\bopacity-0\b/u,
      /\bfocus-visible:opacity/u,
    ],
    guidance:
      "Row actions get their visibility from NavRow / SectionHeader / Revealer (components/row-actions.tsx), never from classes written in the list.",
  },
];

/**
 * V9: a button whose only content is an icon has no name for a screen reader
 * and no hint for anyone else. It needs an `aria-label` / `label` / `title`
 * (IconButton, RowAction and RowMenu take a required `label` and show it as a
 * tooltip), or must sit directly inside a `<Tooltip>`. Decided on the parsed
 * source, because a button's props and children span lines.
 */
const buttonTags = new Set(["button", "ActionIcon", "UnstyledButton", "Button", "MButton"]);
const nameProps = new Set(["label"]);
const iconTag = /^Icon[A-Z]/u;

// TypeScript 7 ships no JavaScript API, so the parse comes from Prettier (a declared
// dependency): `__debug.parse` hands back the typescript-estree AST, JSX included.
async function parseTsx(text) {
  const prettier = await import("prettier");
  const { ast } = await prettier.__debug.parse(text, { parser: "typescript" });
  return ast;
}

function tagName(name) {
  if (name.type === "JSXIdentifier") return name.name;
  if (name.type === "JSXMemberExpression") return `${tagName(name.object)}.${name.property.name}`;
  return "";
}

async function iconOnlyButtons(text) {
  const found = [];
  // `<CreateMenu tooltip=… trigger={<Button>…</Button>}>` names its trigger for it.
  const hasTooltipProp = (element) =>
    tagName(element.openingElement.name) === "CreateMenu" &&
    element.openingElement.attributes.some(
      (a) => a.type === "JSXAttribute" && a.name.name === "tooltip",
    );
  const visit = (node, parent, ancestors = []) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "JSXElement" && buttonTags.has(tagName(node.openingElement.name))) {
      const props = node.openingElement.attributes;
      const names = props.filter((a) => a.type === "JSXAttribute").map((a) => a.name.name);
      const content = node.children.filter((c) => !(c.type === "JSXText" && c.value.trim() === ""));
      const isIcon = (c) => c.type === "JSXElement" && iconTag.test(tagName(c.openingElement.name));
      const onlyIcons =
        (content.length > 0 && content.every(isIcon)) ||
        (content.length === 0 && names.some((n) => n === "leftSection" || n === "rightSection"));
      const tipped =
        (parent?.type === "JSXElement" && tagName(parent.openingElement.name) === "Tooltip") ||
        ancestors.some((a) => a.type === "JSXElement" && hasTooltipProp(a));
      const spread = props.some((a) => a.type === "JSXSpreadAttribute");
      if (onlyIcons && !spread && !tipped && !names.some((n) => nameProps.has(n)))
        found.push(node.loc.start.line - 1);
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "loc" || key === "range" || key === "parent") continue;
      if (Array.isArray(value)) for (const v of value) visit(v, node, [...ancestors, node]);
      else if (value && typeof value === "object") visit(value, node, [...ancestors, node]);
    }
  };
  try {
    visit(await parseTsx(text), null);
  } catch {
    // a file that does not parse is the compiler's to report, not this rule's
  }
  return found;
}

/**
 * V10: `chrome-pad` (the left padding that clears the window controls while the sidebar is
 * collapsed) goes only on a title row (`data-titlebar-row`). On a wrapper it pushes every row
 * under the controls to the right as well.
 */
async function chromePadOffTitleRow(text) {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node.type !== "string") return;
    if (node.type === "JSXOpeningElement") {
      const attrs = node.attributes.filter((a) => a.type === "JSXAttribute");
      const cls = attrs.find((a) => a.name.name === "className")?.value;
      const pads = cls?.type === "Literal" && /(^|\s)chrome-pad(\s|$)/u.test(String(cls.value));
      if (pads && !attrs.some((a) => a.name.name === "data-titlebar-row"))
        found.push(node.loc.start.line - 1);
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "loc" || key === "range" || key === "parent") continue;
      if (Array.isArray(value)) for (const v of value) visit(v);
      else if (value && typeof value === "object") visit(value);
    }
  };
  try {
    visit(await parseTsx(text));
  } catch {
    // a file that does not parse is the compiler's to report
  }
  return found;
}

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return ignoredDirectories.has(entry.name) ? [] : walk(path);
    return scannedExtensions.has(extname(entry.name)) ? [path] : [];
  });
}

/**
 * `// ui-rules-allow V1` (or `V1 V4`, or the block form in CSS) waives the
 * line it sits on, or the line under it — inside a JSX opening tag there is
 * nowhere to put a trailing comment, so the reason goes on the line above.
 */
function waived(lines, index, id) {
  const pattern = new RegExp(String.raw`ui-rules-allow\s+(?:\w+\s+)*${id}\b`, "u");
  return pattern.test(lines[index]) || (index > 0 && pattern.test(lines[index - 1]));
}

const files = existsSync(scanRoot) ? walk(scanRoot).sort() : [];
const violations = [];

for (const file of files) {
  const lines = readFileSync(file, "utf8").split("\n");
  for (const [index, line] of lines.entries()) {
    for (const rule of rules) {
      if (waived(lines, index, rule.id)) continue;
      const hit = rule.patterns.map((p) => p.exec(line)).find(Boolean);
      if (hit) {
        const where = `${relative(repositoryRoot, file)}:${index + 1}`;
        violations.push(`${where}: ${rule.id} ${hit[0].trim()} — ${rule.guidance}`);
      }
    }
  }
}

for (const file of files.filter((f) => f.endsWith(".tsx"))) {
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  for (const index of await chromePadOffTitleRow(text)) {
    if (waived(lines, index, "V10")) continue;
    violations.push(
      `${relative(repositoryRoot, file)}:${index + 1}: V10 chrome-pad off the title row — Put it on the element with data-titlebar-row; rows below the window controls stay flush left.`,
    );
  }
  for (const index of await iconOnlyButtons(text)) {
    if (waived(lines, index, "V9")) continue;
    violations.push(
      `${relative(repositoryRoot, file)}:${index + 1}: V9 icon-only button — Give it a label: IconButton / RowAction take one and show it as a tooltip, or add aria-label.`,
    );
  }
}

for (const rule of primitiveOnly) {
  for (const name of rule.files) {
    const path = join(scanRoot, name);
    if (!existsSync(path)) continue;
    const lines = readFileSync(path, "utf8").split("\n");
    for (const [index, line] of lines.entries()) {
      if (waived(lines, index, rule.id)) continue;
      const hit = rule.patterns.map((p) => p.exec(line)).find(Boolean);
      if (hit)
        violations.push(
          `${relative(repositoryRoot, path)}:${index + 1}: ${rule.id} ${hit[0]} — ${rule.guidance}`,
        );
    }
  }
}

// A fixture tree holds a handful of files; only the repository owes every cap a file.
const capsMustExist = !process.env.ALIGN_CHECK_ROOT;
for (const cap of caps) {
  const path = join(scanRoot, cap.file);
  if (!existsSync(path)) {
    if (capsMustExist) violations.push(`${cap.file}: missing — ${cap.guidance}`);
    continue;
  }
  if (!cap.must.test(readFileSync(path, "utf8")))
    violations.push(`${cap.file}: lost ${cap.must.source} — ${cap.guidance}`);
}

if (violations.length > 0) {
  console.error(
    `${violations.length} visual-rule violations (docs/product/32 §12.2):\n${violations.join("\n")}`,
  );
  process.exit(1);
}

console.log(
  `Checked ${files.length} ui sources: no shadow, no hover shift, one border, no selection bar; ${caps.length} caps held.`,
);
