import { randomUUID } from "node:crypto";
import { copyFile, mkdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";

import { contentTypeOf, MAX_ATTACHMENT_BYTES, safeFileName } from "../runtime/files.js";

export { contentTypeOf, MAX_ATTACHMENT_BYTES, safeFileName };

/*
 * Files exchanged with an agent through the runtime's own attachment commands
 * (`attachment download <id>` / `attachment upload <file>`, the CLI side of
 * third_party/multica/…/server/cmd/multica/cmd_attachment.go). What a person
 * attaches is copied here for the conversation it belongs to; what an agent
 * uploads is handed to the session that ran it, which stores it with the Run.
 */

export interface Attachment {
  readonly id: string;
  /** The conversation (`chat_session_id`) whose tasks may read it. */
  readonly chat: string;
  readonly filename: string;
  readonly contentType: string;
  readonly path: string;
  readonly size: number;
  readonly createdAt: string;
}

/** The attachment shape the CLI reads (`cli.AttachmentResponse`). */
export function attachmentResponse(a: Attachment) {
  const url = `/api/attachments/${a.id}/content`;
  return {
    id: a.id,
    url,
    download_url: url,
    markdown_url: url,
    filename: a.filename,
    content_type: a.contentType,
    size_bytes: a.size,
    created_at: a.createdAt,
  };
}

export class AttachmentStore {
  readonly #dir: string;
  readonly #items = new Map<string, Attachment>();

  constructor(dir: string) {
    this.#dir = dir;
  }

  get(id: string): Attachment | undefined {
    return this.#items.get(id);
  }

  /** Copies `path` in, so it outlives the turn that staged it. */
  async add(
    chat: string,
    file: { readonly path: string; readonly name?: string; readonly contentType?: string },
  ): Promise<Attachment> {
    const info = await stat(file.path);
    if (!info.isFile()) throw new Error(`Not a file: ${file.path}`);
    if (info.size > MAX_ATTACHMENT_BYTES) throw new Error(`File too large: ${file.path}`);
    const id = randomUUID();
    const filename = safeFileName(file.name ?? file.path);
    const dir = join(this.#dir, id);
    await mkdir(dir, { recursive: true });
    const path = join(dir, filename);
    await copyFile(file.path, path);
    const item: Attachment = {
      id,
      chat,
      filename,
      contentType: file.contentType ?? contentTypeOf(filename),
      path,
      size: info.size,
      createdAt: new Date().toISOString(),
    };
    this.#items.set(id, item);
    return item;
  }

  /** Records a file that already lives elsewhere (an agent's upload, stored with its Run). */
  remember(item: Omit<Attachment, "id" | "createdAt">): Attachment {
    const full: Attachment = { ...item, id: randomUUID(), createdAt: new Date().toISOString() };
    this.#items.set(full.id, full);
    return full;
  }

  async clear(): Promise<void> {
    this.#items.clear();
    await rm(this.#dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export interface MultipartPart {
  readonly name: string;
  readonly filename?: string;
  readonly data: Buffer;
}

/** A `multipart/form-data` body, as `mime/multipart` writes it. */
export function parseMultipart(body: Buffer, contentType: string): MultipartPart[] {
  const boundary = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const mark = boundary?.[1] ?? boundary?.[2];
  if (!mark) return [];
  const delimiter = Buffer.from(`--${mark}`);
  const parts: MultipartPart[] = [];
  let at = body.indexOf(delimiter);
  while (at !== -1) {
    const start = at + delimiter.length;
    if (body.subarray(start, start + 2).toString() === "--") break;
    const next = body.indexOf(delimiter, start);
    if (next === -1) break;
    const chunk = body.subarray(start + 2, next - 2); // past CRLF, before CRLF
    const split = chunk.indexOf("\r\n\r\n");
    if (split !== -1) {
      const head = chunk.subarray(0, split).toString("utf8");
      const name = /[;\s]name="([^"]*)"/i.exec(head)?.[1];
      const filename = /filename="([^"]*)"/i.exec(head)?.[1];
      if (name !== undefined)
        parts.push({
          name,
          ...(filename !== undefined ? { filename } : {}),
          data: chunk.subarray(split + 4),
        });
    }
    at = next;
  }
  return parts;
}
