import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
// Tests point the scan at a fixture tree; everything else scans the repository.
const repositoryRoot = process.env.ALIGN_CHECK_ROOT
  ? resolve(process.env.ALIGN_CHECK_ROOT)
  : resolve(scriptDirectory, "../..");
const archiveRoot = join(repositoryRoot, ".archive");
const agentTasksRoot = join(repositoryRoot, ".agents", "tasks");
// The docs site resolves root-relative links itself; `vitepress build` fails on dead links.
const docsSiteRoot = join(repositoryRoot, "apps", "docs");

const ignoredDirectories = new Set([
  ".align-worktrees",
  ".git",
  ".turbo",
  ".worktrees",
  "coverage",
  "dist",
  "node_modules",
  "out",
  "target",
]);

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (
      entry.isDirectory() &&
      (path === archiveRoot ||
        path === agentTasksRoot ||
        path === docsSiteRoot ||
        ignoredDirectories.has(entry.name))
    ) {
      return [];
    }
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const markdownFiles = walk(repositoryRoot).filter((path) => extname(path) === ".md");

const errors = [];
const markdownLink = /!?\[[^\]]*]\(([^)]+)\)/g;

function stripCode(markdown) {
  return markdown.replace(/```[\s\S]*?```|`[^`\n]+`/g, "");
}

const vendoredSubtreePattern =
  /^third_party\/[^/]+\/[0-9a-f]{40}\/(?:packages|vendor|server|docs)\//u;

for (const file of markdownFiles) {
  const normalizedPath = relative(repositoryRoot, file).replaceAll("\\", "/");
  if (vendoredSubtreePattern.test(normalizedPath)) {
    continue;
  }
  const source = stripCode(readFileSync(file, "utf8"));
  for (const match of source.matchAll(markdownLink)) {
    let target = match[1].trim();
    if (target.startsWith("<") && target.endsWith(">")) {
      target = target.slice(1, -1);
    }

    target = target.split(/\s+["']/u, 1)[0];
    if (target === "" || target.startsWith("#") || /^(?:https?|mailto|app):/u.test(target)) {
      continue;
    }

    const pathPart = target.split("#", 1)[0];
    let decoded;
    try {
      decoded = decodeURIComponent(pathPart);
    } catch {
      errors.push(`${file}: invalid URL encoding in link ${target}`);
      continue;
    }

    const resolved = decoded.startsWith("/") ? decoded : resolve(dirname(file), decoded);
    if (!existsSync(resolved)) {
      errors.push(`${file}: missing local link target ${target}`);
    }
  }
}

// Current work and local skills remain checked when earlier docs are archived.
// Keep the previous documentation locations covered if they are used again.
const canonicalDirectories = [
  ".work",
  ".agents/skills",
  "docs/product",
  "docs/engineering",
  "docs/quality",
  "docs/templates",
]
  .map((name) => join(repositoryRoot, name))
  .filter((path) => existsSync(path) && statSync(path).isDirectory());

// READMEs are the first prose a reader meets, so they are held to the canonical
// vocabulary too. Vendored copies under third_party keep their upstream wording,
// and so does the retired documentation under docs/archive.
const exemptReadmePrefixes = ["third_party/", "docs/archive/"];
const readmeFiles = markdownFiles.filter((path) => {
  const normalized = relative(repositoryRoot, path).replaceAll("\\", "/");
  return (
    basename(path) === "README.md" && !exemptReadmePrefixes.some((p) => normalized.startsWith(p))
  );
});

const terminologyFiles = [
  ...new Set([
    ...canonicalDirectories.flatMap((directory) =>
      walk(directory).filter((path) => extname(path) === ".md"),
    ),
    ...readmeFiles,
  ]),
];

const forbiddenTerms = [
  [/\bWorkItem\b/u, "Use Work Object."],
  [/\bWork Item\b/u, "Use Work Object."],
  [/\bAttempt\b/u, "Use Run; retry creates a new Run."],
  [/\bD0\b/u, "Use the complete end-to-end batch names."],
  [/\bMVP\b/u, "Do not describe the architecture as an MVP."],
  [/\bAxon\b/u, "This product is Align, not Axon."],
  [/\bCanvas Agent\b/u, "The product is Align; the old name stays only in archived documentation."],
  [/localhost:4310\b/u, "No fixed renderer/control port."],
];

for (const file of terminologyFiles) {
  const lines = readFileSync(file, "utf8").split("\n");
  for (const [index, line] of lines.entries()) {
    for (const [pattern, guidance] of forbiddenTerms) {
      if (pattern.test(line)) {
        errors.push(`${file}:${index + 1}: ${pattern} — ${guidance}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exit(1);
}

console.log(
  `Validated ${markdownFiles.length} Markdown files: local links and canonical terminology are clean.`,
);
