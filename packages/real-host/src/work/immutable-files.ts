import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, lstat, mkdir, open, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";

/** Atomic create-only records. Existing versions are never overwritten, even by another Host. */
export class ImmutableFiles {
  constructor(private root: string) {}
  private async directory(path: string, create: boolean) {
    let at = this.root;
    for (const part of path.split("/")) {
      if (!part || part === "." || part === "..") throw new Error("Invalid immutable record path");
      at = join(at, part);
      if (create)
        await mkdir(at).catch((e: NodeJS.ErrnoException) => {
          if (e.code !== "EEXIST") throw e;
        });
      const stat = await lstat(at);
      if (!stat.isDirectory() || stat.isSymbolicLink())
        throw new Error("Record directory must not be a symlink");
    }
  }
  async read(path: string): Promise<string | null> {
    try {
      await this.directory(dirname(path), false);
      const file = await open(join(this.root, path), constants.O_RDONLY | constants.O_NOFOLLOW);
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > 32 * 1024 * 1024)
          throw new Error("Invalid immutable record");
        return await file.readFile("utf8");
      } finally {
        await file.close();
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  async create(path: string, content: string): Promise<string> {
    if (Buffer.byteLength(content) > 32 * 1024 * 1024) throw new Error("Record exceeds size limit");
    await this.directory(dirname(path), true);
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
      await link(temporary, target).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== "EEXIST") throw e;
      });
      const saved = await this.read(path);
      if (saved === null) throw new Error("Immutable record readback failed");
      return saved;
    } finally {
      await rm(temporary, { force: true });
    }
  }
  async list(path: string): Promise<readonly string[]> {
    try {
      await this.directory(path, false);
      const files = await readdir(join(this.root, path));
      if (files.length > 10_000) throw new Error("Too many immutable records");
      return files;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }
}
