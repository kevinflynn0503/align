/*
 * A Markdown file on disk may open with a YAML front-matter block. The editor
 * draws prose, not metadata, so the block never reaches it: it is cut off on
 * load, shown beside the document as its own row, and put back byte for byte
 * on save. Everything here is text in, text out — no YAML is parsed.
 */

export interface MarkdownFile {
  /**
   * The block exactly as it stands — fences, trailing blank line and all — or
   * the empty string when the file opens straight into prose. Concatenating it
   * with the body reproduces the file.
   */
  readonly frontMatter: string;
  readonly body: string;
}

/** `---` on its own first line, then anything, then a closing `---` line. */
const BLOCK = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)\r?\n?/;

export function splitFrontMatter(text: string): MarkdownFile {
  const match = BLOCK.exec(text);
  if (!match) return { frontMatter: "", body: text };
  return { frontMatter: match[0], body: text.slice(match[0].length) };
}

/**
 * The file as it goes back to disk. The body ends in exactly one newline —
 * the one normalisation the round trip is allowed — so a save never leaves a
 * file without its final line break, and never grows one blank line per save.
 */
export function joinFrontMatter({ frontMatter, body }: MarkdownFile): string {
  const trimmed = body.replace(/\s+$/, "");
  return trimmed ? `${frontMatter}${trimmed}\n` : frontMatter;
}

/** The YAML inside the fences, for the collapsed row that shows it. */
export function frontMatterText(frontMatter: string): string {
  return frontMatter
    .replace(/^---[ \t]*\r?\n/, "")
    .replace(/\r?\n---[ \t]*(?:\r?\n|$)[\s\S]*$/, "");
}
