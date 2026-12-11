import type { TimelineEvent, TurnAttachment } from "@align/contracts";
import { lstat, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { contentTypeOf, MAX_ATTACHMENT_BYTES, safeFileName } from "../../runtime/files.js";

/*
 * Files a person attaches to a message (`TurnOptions.attachments`). Each is
 * copied into the Run's own directory, so the Run keeps exactly what was sent
 * whatever happens to the project file later, and becomes a `file` event and
 * a file the agent can fetch.
 */

export interface SavedAttachment {
  readonly path: string;
  readonly name: string;
  readonly contentType: string;
  readonly size: number;
}

/** Writes `bytes` as `name` in `dir`, numbering the name instead of overwriting. */
async function writeUnique(dir: string, name: string, write: (path: string) => Promise<void>) {
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${stem}-${n}${ext}`;
    const path = join(dir, candidate);
    try {
      await write(path);
      return { path, name: candidate };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST" || n >= 1000) throw error;
    }
  }
}

export async function saveTurnAttachments(
  runDir: string,
  attachments: readonly TurnAttachment[] | undefined,
): Promise<SavedAttachment[]> {
  if (!attachments?.length) return [];
  if (attachments.length > 20) throw new Error("At most 20 attachments per message");
  const dir = join(runDir, "attachments");
  await mkdir(dir, { recursive: true });
  const saved: SavedAttachment[] = [];
  for (const attachment of attachments) {
    const { name, dataUrl } = attachment as { name?: unknown; dataUrl?: unknown };
    if (typeof name !== "string" || typeof dataUrl !== "string")
      throw new Error("Invalid attachment");
    if (dataUrl.length > MAX_ATTACHMENT_BYTES * 1.4)
      throw new Error("Attachment exceeds size limit");
    const match = /^data:([^;,]*)(?:;[^,]*)?;base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl);
    if (!match) throw new Error("Unsupported attachment data");
    const bytes = Buffer.from(match[2]!, "base64");
    const written = await writeUnique(dir, safeFileName(name), (path) =>
      writeFile(path, bytes, { flag: "wx", mode: 0o600 }),
    );
    saved.push({
      ...written,
      contentType: match[1] || contentTypeOf(written.name),
      size: bytes.length,
    });
  }
  return saved;
}

export function attachmentEvents(saved: readonly SavedAttachment[]): TimelineEvent[] {
  const at = new Date().toISOString();
  return saved.map((file) => ({ kind: "file", at, role: "human", ...file }));
}

/** A file a Run's timeline shows, as a data URL; anything else is refused. */
export async function readTimelineFile(
  events: readonly TimelineEvent[],
  path: string,
): Promise<string> {
  const event = events.find(
    (e): e is Extract<TimelineEvent, { kind: "file" }> => e.kind === "file" && e.path === path,
  );
  if (!event) throw new Error("This file is not part of the Run");
  const info = await lstat(path);
  if (!info.isFile()) throw new Error("File is no longer available");
  if (info.size > 32 * 1024 * 1024) throw new Error("File is too large to preview");
  return `data:${event.contentType};base64,${(await readFile(path)).toString("base64")}`;
}
