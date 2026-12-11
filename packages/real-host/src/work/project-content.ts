import {
  canvasNotePath,
  EMPTY_CANVAS_NOTE,
  isCanvasNotePath,
  isProjectContentPath,
  NOTES_INDEX_PATH,
  parseNotesIndex,
  serializeNotesIndex,
  starterNote,
  type Language,
  type NotesIndex,
  projectMaterialSource,
  projectNoteTitle,
  parseConversation,
  conversationPath,
  type ProjectImage,
  type ProjectNote,
} from "@align/contracts";
import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { withWorkWrite } from "./files/write-queue.js";

import {
  imageMime,
  MAX_CONTEXT_IMAGE_BYTES,
  readBoundedContextFile,
  readRegisteredImage,
} from "./context-assets.js";

const MAX_TEXT_BYTES = 16 * 1024 * 1024;
const MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};
const ASSET = /^\.work\/assets\/([a-f0-9]{64})\.(png|jpg|gif|webp)$/;
const MATERIAL_PDF = /^\.work\/materials\/([a-f0-9]{64})\.pdf$/;
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Project-owned notes, decisions, canvas and image bytes; registered context keeps its own API. */
export class ProjectContentFiles {
  constructor(readonly root: string) {}

  async #directory(path: string, create: boolean): Promise<void> {
    let current = this.root;
    for (const part of path.split("/")) {
      current = join(current, part);
      if (create)
        await mkdir(current).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "EEXIST") throw error;
        });
      const info = await lstat(current);
      if (!info.isDirectory() || info.isSymbolicLink())
        throw new Error("Project content directory must not be a symlink");
    }
  }

  async read(path: string): Promise<string | null> {
    if (!isProjectContentPath(path)) throw new Error("Invalid project content path");
    try {
      await this.#directory(dirname(path), false);
      const info = await lstat(join(this.root, path));
      if (!info.isFile() || info.isSymbolicLink())
        throw new Error("Project content must be a regular file");
      return (await readBoundedContextFile(this.root, path, MAX_TEXT_BYTES)).toString("utf8");
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  write(path: string, content: string, expectedContent: string | null): Promise<void> {
    return withWorkWrite(this.root, async () => {
      if (!isProjectContentPath(path)) throw new Error("Invalid project content path");
      if (typeof content !== "string" || Buffer.byteLength(content) > MAX_TEXT_BYTES)
        throw new Error("Project content exceeds size limit");
      if (typeof expectedContent !== "string" && expectedContent !== null)
        throw new Error("Expected content is required");
      if (
        path.startsWith(".work/conversations/") &&
        conversationPath(parseConversation(content).id) !== path
      )
        throw new Error("Conversation identity does not match its file");
      await this.#directory(dirname(path), true);
      if ((await this.read(path)) !== expectedContent) throw new Error("PROJECT_CONTENT_CONFLICT");
      const target = join(this.root, path);
      const temporary = `${target}.${randomUUID()}.tmp`;
      try {
        const file = await open(
          temporary,
          constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
          0o600,
        );
        try {
          await file.writeFile(content);
          await file.sync();
        } finally {
          await file.close();
        }
        if ((await this.read(path)) !== expectedContent)
          throw new Error("PROJECT_CONTENT_CONFLICT");
        await rename(temporary, target);
      } finally {
        await rm(temporary, { force: true });
      }
    });
  }

  /** Removes one project file if it still holds `expectedContent`. */
  remove(path: string, expectedContent: string): Promise<void> {
    return withWorkWrite(this.root, async () => {
      if (!isProjectContentPath(path)) throw new Error("Invalid project content path");
      if ((await this.read(path)) !== expectedContent) throw new Error("PROJECT_CONTENT_CONFLICT");
      await rm(join(this.root, path), { force: true });
    });
  }

  async notes(): Promise<readonly ProjectNote[]> {
    try {
      await this.#directory(".work/notes", false);
    } catch (error) {
      if (missing(error)) return [];
      throw error;
    }
    const index = parseNotesIndex(await this.read(NOTES_INDEX_PATH));
    const entries = await readdir(join(this.root, ".work/notes"), { withFileTypes: true });
    const notes: ProjectNote[] = [];
    for (const entry of entries) {
      const path = `.work/notes/${entry.name}`;
      if (!entry.isFile() || !isProjectContentPath(path)) continue;
      if (isCanvasNotePath(path)) {
        const id = entry.name.slice(0, -".excalidraw.json".length);
        const info = await stat(join(this.root, path));
        notes.push({
          id,
          path,
          title: index.canvasTitles[id] ?? "",
          updatedAt: info.mtime.toISOString(),
          kind: "canvas",
        });
        continue;
      }
      if (!path.endsWith(".md")) continue;
      const content = await this.read(path);
      if (content === null) continue;
      const info = await stat(join(this.root, path));
      const material = projectMaterialSource(content);
      notes.push({
        id: entry.name.slice(0, -3),
        path,
        title: projectNoteTitle(content),
        updatedAt: info.mtime.toISOString(),
        ...(material ? { material } : {}),
      });
    }
    return notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  /** The Host's own record beside the notes (canvas titles, starter note offered). */
  async #updateIndex(change: (index: NotesIndex) => NotesIndex): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const old = await this.read(NOTES_INDEX_PATH);
      const next = serializeNotesIndex(change(parseNotesIndex(old)));
      if (next === old) return;
      try {
        await this.write(NOTES_INDEX_PATH, next, old);
        return;
      } catch (error) {
        if (!(error instanceof Error) || error.message !== "PROJECT_CONTENT_CONFLICT") throw error;
      }
    }
    throw new Error("PROJECT_CONTENT_CONFLICT");
  }

  /** A hand-drawn canvas note: an empty scene file plus its title in the index. */
  async createCanvas(title: string, id: string = randomUUID()): Promise<ProjectNote> {
    const next = title.replace(/\s+/g, " ").trim().slice(0, 160);
    if (!next) throw new Error("A canvas requires a title");
    const path = canvasNotePath(id);
    await this.write(path, EMPTY_CANVAS_NOTE, null);
    await this.#updateIndex((index) => ({
      ...index,
      canvasTitles: { ...index.canvasTitles, [id]: next },
    }));
    const note = (await this.notes()).find((item) => item.id === id);
    if (!note) throw new Error("Canvas note is unavailable");
    return note;
  }

  /** Moves an existing scene in as a canvas note; a retry after a partial run finds it done. */
  async adoptCanvas(id: string, title: string, scene: string): Promise<void> {
    const path = canvasNotePath(id);
    if ((await this.read(path)) === null) await this.write(path, scene, null);
    await this.#updateIndex((index) => ({
      ...index,
      canvasTitles: { ...index.canvasTitles, [id]: title.replace(/\s+/g, " ").trim() },
    }));
  }

  renameCanvas(id: string, title: string): Promise<void> {
    const next = title.replace(/\s+/g, " ").trim().slice(0, 160);
    if (!next) throw new Error("A canvas requires a title");
    return this.#updateIndex((index) => ({
      ...index,
      canvasTitles: { ...index.canvasTitles, [id]: next },
    }));
  }

  async removeCanvas(id: string): Promise<void> {
    const path = canvasNotePath(id);
    const old = await this.read(path);
    if (old === null) throw new Error("Source note is unavailable");
    await this.remove(path, old);
    await this.#updateIndex((index) => {
      const { [id]: _gone, ...rest } = index.canvasTitles;
      return { ...index, canvasTitles: rest };
    });
  }

  #starter: Promise<void> | null = null;
  /**
   * The first time a project's notes are listed, one starter note is written — unless the
   * project already has notes. The index remembers it was offered, so deleting it keeps it gone.
   */
  ensureStarter(language: Language): Promise<void> {
    this.#starter ??= this.#writeStarter(language).catch(() => {
      this.#starter = null;
    });
    return this.#starter;
  }
  async #writeStarter(language: Language): Promise<void> {
    if (parseNotesIndex(await this.read(NOTES_INDEX_PATH)).starterWritten) return;
    const existing = (await this.notes()).length;
    await this.#updateIndex((index) => ({ ...index, starterWritten: true }));
    if (existing === 0)
      await this.write(`.work/notes/${randomUUID()}.md`, starterNote(language), null);
  }
  async conversationFiles(): Promise<string[]> {
    try {
      await this.#directory(".work/conversations", false);
    } catch (error) {
      if (missing(error)) return [];
      throw error;
    }
    const entries = await readdir(join(this.root, ".work/conversations"), { withFileTypes: true });
    return entries
      .filter(
        (entry) => entry.isFile() && isProjectContentPath(`.work/conversations/${entry.name}`),
      )
      .map((entry) => `.work/conversations/${entry.name}`);
  }

  async selectionProposalFiles(): Promise<string[]> {
    try {
      await this.#directory(".work/selection-proposals", false);
    } catch (error) {
      if (missing(error)) return [];
      throw error;
    }
    const entries = await readdir(join(this.root, ".work/selection-proposals"), {
      withFileTypes: true,
    });
    return entries
      .filter(
        (entry) =>
          entry.isFile() && isProjectContentPath(`.work/selection-proposals/${entry.name}`),
      )
      .map((entry) => `.work/selection-proposals/${entry.name}`);
  }

  async addImage(input: { dataUrl: string }): Promise<ProjectImage> {
    if (typeof input?.dataUrl !== "string" || input.dataUrl.length > MAX_CONTEXT_IMAGE_BYTES * 1.4)
      throw new Error("Image exceeds size limit");
    const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]*={0,2})$/.exec(
      input.dataUrl,
    );
    if (!match) throw new Error("Unsupported image data");
    const bytes = Buffer.from(match[2]!, "base64");
    const mimeType = imageMime(bytes);
    if (!mimeType || mimeType !== match[1] || bytes.length > MAX_CONTEXT_IMAGE_BYTES)
      throw new Error("Unsupported or mismatched image MIME type");
    const hash = createHash("sha256").update(bytes).digest("hex");
    const path = `.work/assets/${hash}.${MIME_EXT[mimeType]}`;
    await this.#directory(".work/assets", true);
    await writeFile(join(this.root, path), bytes, { flag: "wx", mode: 0o600 }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      },
    );
    await this.readImage(path);
    return { path, mimeType };
  }

  /** Original PDF bytes belong to their note import; they are not a second registered material. */
  async addMaterialPdf(bytes: Uint8Array, expectedHash: string): Promise<string> {
    if (
      !Buffer.from(bytes.subarray(0, 5)).equals(Buffer.from("%PDF-")) ||
      createHash("sha256").update(bytes).digest("hex") !== expectedHash
    )
      throw new Error("MATERIAL_PDF_INVALID");
    const path = `.work/materials/${expectedHash}.pdf`;
    await this.#directory(".work/materials", true);
    await writeFile(join(this.root, path), bytes, { flag: "wx", mode: 0o600 }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "EEXIST") throw error;
      },
    );
    const info = await lstat(join(this.root, path));
    if (!info.isFile() || info.isSymbolicLink() || !MATERIAL_PDF.test(path))
      throw new Error("MATERIAL_PDF_INVALID");
    return path;
  }

  async readImage(path: string): Promise<string> {
    const match = ASSET.exec(path);
    if (!match) throw new Error("Invalid project image path");
    await this.#directory(".work/assets", false);
    const info = await lstat(join(this.root, path));
    if (!info.isFile() || info.isSymbolicLink())
      throw new Error("Project image must be a regular file");
    const mime = Object.entries(MIME_EXT).find(([, ext]) => ext === match[2])![0];
    return readRegisteredImage(this.root, { path, mime_type: mime, sha256: match[1]! });
  }
}
