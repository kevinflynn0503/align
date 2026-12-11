import { Markdown } from "../../../components/markdown.js";

export const isMarkdown = (ext: string) => ext === "md" || ext === "markdown";

export function MarkdownViewer({
  text,
  highlights,
  hover,
  onOpenFile,
}: {
  text: string;
  highlights: string[];
  hover: string | null;
  onOpenFile: (href: string) => void;
}) {
  return (
    <Markdown
      content={text}
      measure
      highlights={highlights}
      activeHighlight={hover}
      onOpenFile={onOpenFile}
    />
  );
}
