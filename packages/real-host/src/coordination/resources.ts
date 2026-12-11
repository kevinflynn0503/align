import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

/** The coordination payloads share the resource directory selected by the desktop Host. */
export function packagedResourcePath(name: string): string | undefined {
  const root = process.env.ALIGN_RESOURCE_DIR?.trim();
  if (!root) return undefined;
  if (
    !isAbsolute(root) ||
    isAbsolute(name) ||
    name.split(/[\\/]/).some((part) => !part || part === ".." || part === ".")
  )
    throw new Error("Invalid Align resource directory or resource name");
  return join(root, name);
}

export function readHostResource(name: string, developmentPaths: readonly string[]): string {
  const packaged = packagedResourcePath(name);
  if (packaged) {
    try {
      return readFileSync(packaged, "utf8");
    } catch {
      throw new Error(`Packaged Align resource is missing or unreadable: ${name}`);
    }
  }
  for (const file of developmentPaths) {
    try {
      return readFileSync(file, "utf8");
    } catch {
      /* Source and plain Node builds keep their development resource locations. */
    }
  }
  throw new Error(`Align resource is missing or unreadable: ${name}`);
}
