import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";

import { Section } from "./section.js";
import type { Work, WorkActions } from "./use-work.js";

/** Each block the browser made while typing is one line; text nodes split on their own newlines. */
function linesOf(element: HTMLElement): string[] {
  const lines: string[] = [];
  element.childNodes.forEach((child) => {
    const text = child.textContent ?? "";
    if (child.nodeType === Node.ELEMENT_NODE && (child as HTMLElement).tagName === "BR") return;
    lines.push(...text.split("\n"));
  });
  return lines.map((line) => line.trim()).filter(Boolean);
}

/**
 * What counts as done, one line per criterion. It reads as a list and edits as
 * plain text: click into it, one criterion per line, leave to save. A task is
 * judged against these words, so they stay apart from the body above.
 */
export function WorkAcceptance({ work, actions }: { work: Work; actions: WorkActions }) {
  const lines = work.acceptance.split("\n").filter((line) => line.trim());
  const placeholder = msg("写下怎样算完成，一行一条…");
  return (
    <Section title={msg("验收")}>
      <div
        key={`${work.id}:${work.acceptance}`}
        role="textbox"
        aria-multiline="true"
        aria-label={msg("验收")}
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        className={cn(
          "-mx-1.5 whitespace-pre-wrap rounded-md px-1.5 py-1 text-[13.5px] leading-[1.7] text-text-1 outline-none hover:bg-hover focus:bg-hover",
          "[&>div]:relative [&>div]:pl-5 [&>div]:before:absolute [&>div]:before:left-0.5 [&>div]:before:top-[0.65em] [&>div]:before:size-[7px] [&>div]:before:rounded-full [&>div]:before:border [&>div]:before:border-text-3",
          !lines.length && "text-text-3",
        )}
        onFocus={(e) => {
          if (!lines.length) e.currentTarget.textContent = "";
        }}
        onBlur={(e) => {
          const next = linesOf(e.currentTarget).join("\n");
          if (next !== work.acceptance) actions.setAcceptance(next);
          else if (!next) e.currentTarget.textContent = placeholder;
        }}
      >
        {lines.length ? lines.map((line, index) => <div key={index}>{line}</div>) : placeholder}
      </div>
    </Section>
  );
}
