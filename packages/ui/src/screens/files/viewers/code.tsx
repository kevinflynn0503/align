import { SourceView } from "../../../components/csv-table.js";

export const CODE_EXT = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "css",
  "sh",
  "py",
  "go",
  "rs",
  "toml",
  "ini",
]);

export function CodeViewer({ text }: { text: string }) {
  return <SourceView text={text} />;
}
