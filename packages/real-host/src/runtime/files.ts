import { basename, extname } from "node:path";

/* Names, kinds and sizes of the files a person and an agent exchange in a conversation. */

export const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;

const TYPES: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".html": "text/html",
  ".zip": "application/zip",
};

/** What a file is, by its name; the CLI always sends `application/octet-stream`. */
export function contentTypeOf(name: string): string {
  return TYPES[extname(name).toLowerCase()] ?? "application/octet-stream";
}

/** A file name safe to place in a directory: no path, no control characters. */
export function safeFileName(name: string): string {
  const base = basename(name.replaceAll("\\", "/"))
    .replace(/[<>:"|?*]/g, "_")
    .replace(/[^ -\uFFFF]/g, "_")
    .trim();
  return base && base !== "." && base !== ".." ? base.slice(0, 200) : "file";
}
