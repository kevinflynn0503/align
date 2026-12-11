import { contentRevision, type ContentVersion } from "@align/contracts";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { imageMime, MAX_CONTEXT_IMAGE_BYTES } from "../../work/context-assets.js";

const EXTENSION: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

export interface StagedPromptImages {
  readonly images: readonly {
    readonly path: string;
    readonly detail: "original";
  }[];
  cleanup(): Promise<void>;
}

/** Materialise verified immutable image bytes only for the lifetime of one CLI turn. */
export async function stagePromptImages(
  runDir: string,
  versions: readonly ContentVersion[],
): Promise<StagedPromptImages> {
  if (!versions.length) return { images: [], cleanup: async () => undefined };
  await mkdir(runDir, { recursive: true });
  const directory = await mkdtemp(join(runDir, "prompt-images-"));
  try {
    const paths = new Map<string, string>();
    for (const version of versions) {
      if (
        version.format !== "image" ||
        !/^[a-f0-9]{64}$/.test(version.revision) ||
        (await contentRevision(version)) !== version.revision
      )
        throw new Error("Prompt image failed fixed-version verification");
      const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]*={0,2})$/.exec(
        version.body,
      );
      if (!match) throw new Error("Prompt image has unsupported data");
      const bytes = Buffer.from(match[2]!, "base64");
      const mime = imageMime(bytes);
      if (
        !mime ||
        mime !== match[1] ||
        bytes.length > MAX_CONTEXT_IMAGE_BYTES ||
        bytes.length === 0
      )
        throw new Error("Prompt image failed MIME or size verification");
      let path = paths.get(version.revision);
      if (!path) {
        path = join(directory, `${version.revision}.${EXTENSION[mime]}`);
        await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
        const info = await lstat(path);
        if (!info.isFile() || info.isSymbolicLink() || !(await readFile(path)).equals(bytes))
          throw new Error("Prompt image materialisation readback failed");
        paths.set(version.revision, path);
      }
    }
    return {
      images: versions.map((version) => ({
        path: paths.get(version.revision)!,
        detail: "original",
      })),
      cleanup: () => rm(directory, { recursive: true, force: true }),
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
