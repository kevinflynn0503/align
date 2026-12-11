import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Limits apply before allocation and again after the read, including growing files. */
export const MAX_CONTEXT_IMAGE_BYTES = 16 * 1024 * 1024;

export function contextPath(root: string, path: string): string {
  if (!path || isAbsolute(path) || path.includes("\0")) throw new Error("invalid relative path");
  const full = resolve(root, path);
  if (!full.startsWith(resolve(root) + sep)) throw new Error("path leaves the project");
  return relative(root, full).split(sep).join("/");
}

/** Check real targets too: a registered path is not permission to follow an escaping symlink. */
export async function containedContextFile(root: string, path: string): Promise<string> {
  const normalized = contextPath(root, path);
  const [realRoot, full] = await Promise.all([realpath(root), realpath(resolve(root, normalized))]);
  if (!full.startsWith(realRoot + sep)) throw new Error("file target leaves the project");
  return full;
}

export async function readBoundedContextFile(
  root: string,
  path: string,
  maxBytes: number,
): Promise<Buffer> {
  const full = await containedContextFile(root, path);
  const file = await open(full, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maxBytes)
      throw new Error("file is not regular or exceeds size limit");
    const buffer = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const read = await file.read(buffer, length, buffer.length - length, length);
      if (!read.bytesRead) break;
      length += read.bytesRead;
    }
    if (length > maxBytes) throw new Error("file exceeds size limit");
    if (length !== info.size) throw new Error("file size changed while reading");
    return buffer.subarray(0, length);
  } finally {
    await file.close();
  }
}

export function imageMime(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (["GIF87a", "GIF89a"].includes(bytes.subarray(0, 6).toString("ascii"))) return "image/gif";
  if (
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP"
  )
    return "image/webp";
  return null;
}

/** Inline Markdown images authorize their project-local targets, never arbitrary files or URLs. */
export function contextImageReferences(
  root: string,
  document: string,
  markdown: string,
): Set<string> {
  const paths = new Set<string>();
  const images =
    /!\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|((?:\\.|[^\s)])+))(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g;
  for (const match of markdown.matchAll(images)) {
    const href = match[1] ?? match[2] ?? "";
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) continue;
    try {
      const path = decodeURIComponent(href.split(/[?#]/, 1)[0]!.replace(/\\([\\() ])/g, "$1"));
      const target = path.startsWith("/") ? path.slice(1) : join(dirname(document), path);
      paths.add(contextPath(root, target));
    } catch {
      // A malformed or escaping reference is not permission to read an asset.
    }
  }
  return paths;
}

/** Live document images use current bytes; feedback assets retain their stronger pinned hash checks. */
export async function readDocumentImage(root: string, path: string): Promise<string> {
  const bytes = await readBoundedContextFile(root, path, MAX_CONTEXT_IMAGE_BYTES);
  const mime = imageMime(bytes);
  if (!mime) throw new Error("unsupported image MIME type");
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

export interface RegisteredContextAsset {
  readonly path: string;
  readonly mime_type: string;
  readonly sha256: string;
  readonly size?: number;
}

export async function readRegisteredImage(
  root: string,
  asset: RegisteredContextAsset,
): Promise<string> {
  if (!/^[a-f0-9]{64}$/i.test(asset.sha256)) throw new Error("missing image integrity hash");
  const bytes = await readBoundedContextFile(root, asset.path, MAX_CONTEXT_IMAGE_BYTES);
  if (asset.size !== undefined && bytes.length !== asset.size)
    throw new Error("image size changed");
  const mime = imageMime(bytes);
  if (!mime || mime !== asset.mime_type)
    throw new Error("unsupported or mismatched image MIME type");
  if (createHash("sha256").update(bytes).digest("hex") !== asset.sha256.toLowerCase())
    throw new Error("image integrity check failed");
  return `data:${mime};base64,${bytes.toString("base64")}`;
}
