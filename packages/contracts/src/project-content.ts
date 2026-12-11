/** The first heading or non-empty line labels a note without creating another title record. */
export function projectNoteTitle(markdown: string): string {
  const body = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
  const line = body.split(/\r?\n/).find((value) => value.trim()) ?? "";
  return line
    .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d+\.\s+)?/, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]/g, "")
    .trim()
    .slice(0, 160);
}

/** Narrow product-owned files, never an arbitrary repository write capability. */
export function isProjectContentPath(path: string): boolean {
  return (
    path === ".work/space.json" ||
    /^\.work\/decisions\/[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}\.md$/.test(path) ||
    /^\.work\/notes\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\.md$/.test(path) ||
    isCanvasNotePath(path) ||
    path === NOTES_INDEX_PATH ||
    /^\.work\/conversations\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\.json$/.test(path) ||
    /^\.work\/selection-proposals\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\.json$/.test(path)
  );
}

/** Makes `title` the first heading of a note; a body that starts with prose gets a heading above it. */
export function retitleProjectNote(markdown: string, title: string): string {
  const next = title.replace(/\s+/g, " ").trim().slice(0, 160);
  if (!next) throw new Error("A note requires a title");
  const front = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(markdown)?.[0] ?? "";
  const body = markdown.slice(front.length);
  const lines = body.split("\n");
  const first = lines.findIndex((line) => line.trim());
  if (first >= 0 && /^\s*#{1,6}\s+/.test(lines[first]!)) {
    lines[first] = `# ${next}`;
    return front + lines.join("\n");
  }
  return `${front}# ${next}\n\n${body}`;
}

/** A hand-drawn canvas note: an Excalidraw scene file that lives with the notes. */
export function isCanvasNotePath(path: string): boolean {
  return /^\.work\/notes\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}\.excalidraw\.json$/.test(path);
}
export const canvasNotePath = (id: string): string => `.work/notes/${id}.excalidraw.json`;

/** The scene a new canvas note starts as (what the free canvas itself serialises for nothing drawn). */
export const EMPTY_CANVAS_NOTE = `${JSON.stringify({
  type: "excalidraw",
  version: 2,
  source: "align",
  elements: [],
  appState: {},
  files: {},
})}\n`;

/**
 * The Host's own small record beside the notes: the titles of canvas notes (the drawing file
 * stays plain Excalidraw) and whether the starter note was already offered, so deleting it does
 * not bring it back.
 */
export const NOTES_INDEX_PATH = ".work/notes/index.json";
export interface NotesIndex {
  readonly canvasTitles: Readonly<Record<string, string>>;
  readonly starterWritten: boolean;
}
export function parseNotesIndex(text: string | null): NotesIndex {
  try {
    const value = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    const titles: Record<string, string> = {};
    const raw = value["canvasTitles"];
    if (raw && typeof raw === "object" && !Array.isArray(raw))
      for (const [id, title] of Object.entries(raw))
        if (typeof title === "string") titles[id] = title;
    return { canvasTitles: titles, starterWritten: value["starterWritten"] === true };
  } catch {
    return { canvasTitles: {}, starterWritten: false };
  }
}
export const serializeNotesIndex = (index: NotesIndex): string =>
  `${JSON.stringify(index, null, 2)}\n`;

/** The one note a project's notes start with. */
export function starterNote(language: "zh" | "en"): string {
  return language === "en"
    ? "# Welcome to Notes\n\nJot things down here; images can be pasted in.\nImport a web page or a PDF from the list, and it becomes a note.\n@-mention a note when you talk to an Agent so it reads it.\n"
    : "# 欢迎使用笔记\n\n随手记下想法，也可以直接粘贴图片。\n导入网页或 PDF，它们会成为一篇笔记。\n和 Agent 对话时 @ 一篇笔记，它就会去读。\n";
}
