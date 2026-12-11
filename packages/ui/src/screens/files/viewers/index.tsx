import { Banner } from "../../../components/csv-table.js";
import { msg } from "../../../lib/i18n.js";

import { BinaryViewer } from "./binary.js";
import { CODE_EXT, CodeViewer } from "./code.js";
import { CsvViewer } from "./csv.js";
import { IMAGE_EXT, ImageViewer } from "./image.js";
import { JsonViewer } from "./json.js";
import { isMarkdown, MarkdownViewer } from "./markdown.js";
import { YAML_EXT, YamlViewer } from "./yaml.js";

export { isMarkdown } from "./markdown.js";

const MAX_BYTES = 200 * 1024;

/** Nothing wider than 200 KB reaches a viewer; the rest of the file is announced, not hidden. */
function clip(text: string): { text: string; clipped: boolean } {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length <= MAX_BYTES) return { text, clipped: false };
  return {
    text: new TextDecoder().decode(bytes.slice(0, MAX_BYTES)).replace(/\uFFFD$/, ""),
    clipped: true,
  };
}

/** Picks the viewer by extension. Every branch renders something readable. */
export function Viewer({
  ext,
  content,
  highlights,
  hover,
  onOpenFile,
}: {
  ext: string;
  content: string;
  highlights: string[];
  hover: string | null;
  onOpenFile: (href: string) => void;
}) {
  if (IMAGE_EXT.has(ext)) return <ImageViewer ext={ext} />;

  const { text, clipped } = clip(content);
  const notice = clipped ? (
    <Banner tone="amber">{msg("这个文件超过 200 KB，只显示前 200 KB。")}</Banner>
  ) : null;

  return (
    <>
      {notice}
      {isMarkdown(ext) ? (
        <MarkdownViewer text={text} highlights={highlights} hover={hover} onOpenFile={onOpenFile} />
      ) : ext === "csv" ? (
        <CsvViewer text={text} />
      ) : YAML_EXT.has(ext) ? (
        <YamlViewer text={text} clipped={clipped} />
      ) : ext === "json" ? (
        <JsonViewer text={text} />
      ) : CODE_EXT.has(ext) ? (
        <CodeViewer text={text} />
      ) : (
        <BinaryViewer text={text} />
      )}
    </>
  );
}
