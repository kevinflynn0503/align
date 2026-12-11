import { relative, resolve, sep } from "node:path";

/**
 * A file a Run keeps under the Host's state directory — `runs/<id>/files/…`
 * (what an agent uploaded) or `runs/<id>/attachments/…` (what the person sent)
 * — or `null` for any other path, so the renderer cannot reveal arbitrary files.
 */
export function runFilePath(stateDir: string, path: unknown): string | null {
  if (typeof path !== "string" || !path) return null;
  const full = resolve(path);
  const parts = relative(resolve(stateDir), full).split(sep);
  if (parts[0] === ".." || parts.includes("..")) return null;
  const runs = parts.indexOf("runs");
  return runs >= 0 &&
    parts.length > runs + 3 &&
    (parts[runs + 2] === "files" || parts[runs + 2] === "attachments")
    ? full
    : null;
}
