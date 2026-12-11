import {
  canvasNotePath,
  EMPTY_CANVAS_NOTE,
  isCanvasNotePath,
  isProjectContentPath,
  NOTES_INDEX_PATH,
  parseNotesIndex,
  serializeNotesIndex,
  starterNote,
  type NotesIndex,
  projectMaterialSource,
  projectNoteTitle,
  parseConversation,
  conversationPath,
  type ProjectImage,
  type ProjectNote,
} from "@align/contracts";
import type { MockState } from "./state.js";

/** Canonical content is a view over the same project file map used by registered context. */
export class MockProjectContent {
  private modified = new Map<string, Map<string, string>>();
  private seededAt = new Date(Date.now() - 1).toISOString();
  constructor(
    private state: Pick<MockState, "project" | "files">,
    private changed: () => void,
  ) {}
  private files(expectedRoot: string) {
    if (!expectedRoot || this.state.project?.repoRoot !== expectedRoot)
      throw new Error("The file belongs to a different project");
    return this.state.files;
  }
  private touch(path: string, root: string): void {
    let times = this.modified.get(root);
    if (!times) this.modified.set(root, (times = new Map()));
    times.set(path, new Date().toISOString());
    this.changed();
  }
  read = async (path: string, root: string): Promise<string | null> => {
    if (!isProjectContentPath(path)) throw new Error("Invalid project content path");
    return this.files(root).get(path) ?? null;
  };
  write = async (
    path: string,
    content: string,
    root: string,
    expected: string | null,
  ): Promise<void> => {
    if (!isProjectContentPath(path)) throw new Error("Invalid project content path");
    const files = this.files(root);
    if (
      path.startsWith(".work/conversations/") &&
      conversationPath(parseConversation(content).id) !== path
    )
      throw new Error("Conversation identity mismatch");
    if ((files.get(path) ?? null) !== expected) throw new Error("PROJECT_CONTENT_CONFLICT");
    files.set(path, content);
    this.touch(path, root);
  };
  remove = (path: string, root: string): void => {
    this.files(root).delete(path);
    this.touch(path, root);
  };
  notes = async (root: string): Promise<readonly ProjectNote[]> => {
    const index = parseNotesIndex(this.files(root).get(NOTES_INDEX_PATH) ?? null);
    return [...this.files(root)]
      .filter(
        ([path]) =>
          path.startsWith(".work/notes/") &&
          isProjectContentPath(path) &&
          (path.endsWith(".md") || isCanvasNotePath(path)),
      )
      .map(([path, content]): ProjectNote => {
        // Seeded repository files predate edits made during this mock session.
        const updatedAt = this.modified.get(root)?.get(path) ?? this.seededAt;
        const name = path.split("/").at(-1)!;
        if (isCanvasNotePath(path)) {
          const id = name.slice(0, -".excalidraw.json".length);
          return { id, path, title: index.canvasTitles[id] ?? "", updatedAt, kind: "canvas" };
        }
        const material = projectMaterialSource(content);
        return {
          id: name.slice(0, -3),
          path,
          title: projectNoteTitle(content),
          updatedAt,
          ...(material ? { material } : {}),
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  };
  private updateIndex(root: string, change: (index: NotesIndex) => NotesIndex): void {
    const files = this.files(root);
    files.set(
      NOTES_INDEX_PATH,
      serializeNotesIndex(change(parseNotesIndex(files.get(NOTES_INDEX_PATH) ?? null))),
    );
    this.touch(NOTES_INDEX_PATH, root);
  }
  createCanvas = async (title: string, root: string): Promise<ProjectNote> => {
    const next = title.replace(/\s+/g, " ").trim();
    if (!next) throw new Error("A canvas requires a title");
    const id = crypto.randomUUID();
    this.files(root).set(canvasNotePath(id), EMPTY_CANVAS_NOTE);
    this.touch(canvasNotePath(id), root);
    this.updateIndex(root, (index) => ({
      ...index,
      canvasTitles: { ...index.canvasTitles, [id]: next },
    }));
    return (await this.notes(root)).find((note) => note.id === id)!;
  };
  renameCanvas = (id: string, title: string, root: string): void => {
    const next = title.replace(/\s+/g, " ").trim();
    if (!next) throw new Error("A canvas requires a title");
    this.updateIndex(root, (index) => ({
      ...index,
      canvasTitles: { ...index.canvasTitles, [id]: next },
    }));
  };
  removeCanvas = (id: string, root: string): void => {
    this.remove(canvasNotePath(id), root);
    this.updateIndex(root, (index) => {
      const { [id]: _gone, ...rest } = index.canvasTitles;
      return { ...index, canvasTitles: rest };
    });
  };
  /** The starter note is written once per project, and not again after it is deleted. */
  ensureStarter = async (root: string, language: "zh" | "en"): Promise<void> => {
    const files = this.files(root);
    if (parseNotesIndex(files.get(NOTES_INDEX_PATH) ?? null).starterWritten) return;
    const empty = (await this.notes(root)).length === 0;
    this.updateIndex(root, (index) => ({ ...index, starterWritten: true }));
    if (empty) {
      const path = `.work/notes/${crypto.randomUUID()}.md`;
      files.set(path, starterNote(language));
      this.touch(path, root);
    }
  };
  addImage = async (input: { dataUrl: string }, root: string): Promise<ProjectImage> => {
    this.files(root);
    const match = /^data:(image\/(png|jpeg|gif|webp));base64,([A-Za-z0-9+/]*={0,2})$/.exec(
      input.dataUrl,
    );
    if (!match || input.dataUrl.length > 16 * 1024 * 1024 * 1.4)
      throw new Error("Unsupported image data");
    const bytes = Uint8Array.from(atob(match[3]!), (char) => char.charCodeAt(0));
    const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
    const path = `.work/assets/${hash}.${match[2] === "jpeg" ? "jpg" : match[2]}`;
    this.files(root).set(path, input.dataUrl);
    this.touch(path, root);
    return { path, mimeType: match[1]! };
  };
  readImage = async (path: string, root: string): Promise<string> => {
    const image = this.files(root).get(path);
    if (!/^\.work\/assets\/[a-f0-9]{64}\.(png|jpg|gif|webp)$/.test(path) || !image)
      throw new Error("No project image asset");
    return image;
  };
  addMaterialPdf = (path: string, dataBase64: string, root: string): void => {
    if (!/^\.work\/materials\/[a-f0-9]{64}\.pdf$/.test(path))
      throw new Error("MATERIAL_PDF_INVALID");
    this.files(root).set(path, dataBase64);
    this.touch(path, root);
  };
  conversationFiles = async (root: string) =>
    [...this.files(root).keys()].filter((path) => path.startsWith(".work/conversations/"));
  selectionProposalFiles = async (root: string) =>
    [...this.files(root).keys()].filter((path) => path.startsWith(".work/selection-proposals/"));
}
