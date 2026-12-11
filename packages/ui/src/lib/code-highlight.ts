import { type Language, LanguageDescription } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { classHighlighter, highlightCode } from "@lezer/highlight";

/*
 * Syntax highlighting for fenced code, one pipeline for both Markdown
 * surfaces: the read-only renderer calls `highlight` and draws the spans, the
 * note editor hands `CODE_LANGUAGES` to its CodeMirror block and paints with
 * the same `classHighlighter`. Both end up as `.tok-*` classes, coloured once
 * in styles.css from the theme tokens, so light and dark need no second table.
 * Grammars are CodeMirror's own, fetched per language on first use.
 */

export const CODE_LANGUAGES = languages;

export interface Token {
  text: string;
  /** `tok-*` classes; empty for plain text. */
  cls: string;
}

const loaded = new Map<LanguageDescription, Promise<Language | null>>();

function grammar(description: LanguageDescription): Promise<Language | null> {
  let hit = loaded.get(description);
  if (!hit) {
    hit = description.load().then(
      (support) => support.language,
      () => null,
    );
    loaded.set(description, hit);
  }
  return hit;
}

/** Tokens per line, or `null` when the language is unknown or its grammar cannot load. */
export async function highlight(code: string, lang: string): Promise<Token[][] | null> {
  const description = lang ? LanguageDescription.matchLanguageName(languages, lang, true) : null;
  if (!description) return null;
  const language = await grammar(description);
  if (!language) return null;
  const lines: Token[][] = [[]];
  highlightCode(
    code,
    language.parser.parse(code),
    classHighlighter,
    (text, cls) => lines[lines.length - 1]!.push({ text, cls }),
    () => lines.push([]),
  );
  return lines;
}
