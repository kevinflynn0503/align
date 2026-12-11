export function esc(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Escapes, then turns `code` spans into <code>. */
export function inlineCode(value: string): string {
  return esc(value).replace(/`([^`]+)`/g, "<code>$1</code>");
}

/**
 * Escapes and honours "\n" as a line break. Headlines (`unbreakable`) keep
 * each line whole so they only break where the copy says; body text may wrap.
 */
export function lines(value: string, unbreakable = true): string {
  return value
    .split("\n")
    .map((line) => (unbreakable ? `<span class="nowrap">${esc(line)}</span>` : esc(line)))
    .join("<br />");
}
