import type { SkillFileEdit } from "@align/contracts";
import { skillPath, treeFromFiles, type SkillTree } from "./skill-tree.js";

export function editSkillTree(
  base: SkillTree | undefined,
  edits: readonly SkillFileEdit[],
): SkillTree {
  const files = new Map(base?.files),
    modes = new Map(base?.modes);
  const seen = new Set<string>();
  for (const edit of edits) {
    const path = skillPath(edit.path);
    if (seen.has(path)) throw new Error("Duplicate Skill edit path");
    seen.add(path);
    if (edit.op === "move") {
      const from = skillPath(edit.from);
      if (from === "SKILL.md" || path === "SKILL.md" || !files.has(from) || files.has(path))
        throw new Error("Invalid Skill file rename");
      files.set(path, files.get(from)!);
      modes.set(path, modes.get(from) ?? 0o644);
      files.delete(from);
      modes.delete(from);
    } else if (edit.op === "delete") {
      if (path === "SKILL.md") throw new Error("SKILL.md cannot be removed");
      files.delete(path);
      modes.delete(path);
    } else {
      files.set(path, Buffer.from(edit.content, "utf8"));
      modes.set(
        path,
        edit.executable === undefined
          ? (modes.get(path) ?? 0o644)
          : edit.executable
            ? 0o755
            : 0o644,
      );
    }
  }
  return treeFromFiles(files, modes);
}
