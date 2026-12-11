/** The Markdown editing surface: the editor, its front-matter handling, its marks. */
export {
  frontMatterText,
  joinFrontMatter,
  type MarkdownFile,
  splitFrontMatter,
} from "./front-matter.js";
export { type EditorMention, MarkdownEditor, type QuoteSelection } from "./markdown-editor.js";
export { DocumentHistory } from "./document-history.js";
export { QUOTE_CLASS, quoteDecorations } from "./quote-marks.js";
