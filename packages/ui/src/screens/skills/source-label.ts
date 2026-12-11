import type { SkillLibrarySource } from "@align/contracts";
import { msg } from "../../lib/i18n.js";
export function skillSourceLabel(source: SkillLibrarySource): string {
  switch (source.kind) {
    case "manual":
      return msg("手工创建");
    case "local":
      return source.path;
    case "archive":
      return source.path;
    case "runtime":
      return `${source.runtimeId} · ${source.sourcePath}`;
    default:
      return source.url;
  }
}
