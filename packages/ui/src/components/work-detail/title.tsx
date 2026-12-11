import type { Work, WorkActions } from "./use-work.js";

/**
 * The title is the work's name and the only way to rename it: click, type,
 * Enter. Ancestor hierarchy already lives in the header breadcrumb and the
 * right-hand `上级` property picker, so it is not repeated a third time here.
 */
export function WorkTitle({ work, actions }: { work: Work; actions: WorkActions }) {
  return (
    <h2
      key={`${work.id}:${work.title}`}
      className="-mx-1.5 min-w-0 break-words rounded-md px-1.5 text-[22px] font-semibold leading-[1.3] tracking-[-0.01em] text-text-1 outline-none hover:bg-hover focus:bg-hover"
      style={{ fontVariationSettings: '"wght" 600' }}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      onBlur={(e) => {
        const next = e.currentTarget.textContent?.trim() ?? "";
        if (next && next !== work.title) actions.setTitle(next);
        else e.currentTarget.textContent = work.title;
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          e.currentTarget.textContent = work.title;
          e.currentTarget.blur();
        }
      }}
    >
      {work.title}
    </h2>
  );
}
