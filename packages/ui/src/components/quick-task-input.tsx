import { IconAlignLeft } from "@tabler/icons-react";
import { type ClipboardEvent, type ReactNode, useRef, useState } from "react";

import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";
import { MentionPopover, useMention } from "../shell/mention.js";
import { imageMarkdown, PastedImageStrip, usePastedImages } from "../shell/pasted-images.js";
import type { Candidate } from "../shell/reference-candidates.js";
import { useStore } from "../store.js";

/*
 * The one-line "add a task" row. It types like a plain input, and it also
 * takes what people paste: an image is saved and shown as a thumbnail in the
 * row, several lines keep the first as the title and the rest as the body.
 * `@` offers the same references as every composer. Enter creates the task —
 * the title is the text, the body carries the rest, the pictures and links to
 * whatever was referenced — and opens it.
 */

/** Split what is in the row into a task title and body; references become links in the body. */
export function quickTaskDraft(
  text: string,
  rest: string,
  picked: readonly Candidate[],
  images: string,
): { title: string; goal: string } {
  const used = picked.filter(
    (item, index) =>
      text.includes(item.ref) && picked.findIndex((p) => p.ref === item.ref) === index,
  );
  let title = text;
  for (const item of used) title = title.split(item.ref).join(" ");
  title = title.replace(/\s+/g, " ").trim() || used[0]?.label || "";
  const links = used.map((item) => `- [${item.label}](${item.href})`).join("\n");
  const goal = [rest.trim(), links, images].filter(Boolean).join("\n\n");
  return { title, goal };
}

export function QuickTaskInput({
  node,
  placeholder,
  className,
  leading,
  action,
}: {
  /** Where the task hangs; without one the row cannot create. */
  node: string | undefined;
  placeholder: string;
  className?: string;
  leading?: ReactNode;
  /** Something after the input that submits too, e.g. a button. */
  action?: (submit: () => void) => ReactNode;
}) {
  const s = useStore();
  const [text, setText] = useState("");
  const [rest, setRest] = useState("");
  const [busy, setBusy] = useState(false);
  const picked = useRef<Candidate[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const pasted = usePastedImages();
  const mention = useMention({
    node,
    text,
    setText,
    input,
    onPick: (item) => picked.current.push(item),
  });

  const submit = async () => {
    if (!node || busy || pasted.uploading) return;
    const draft = quickTaskDraft(text, rest, picked.current, imageMarkdown(pasted.images));
    const title = draft.title || (draft.goal ? msg("新任务") : "");
    if (!title) return;
    setBusy(true);
    try {
      const id = await s.createTask({
        title,
        node,
        ...(draft.goal ? { goal: draft.goal } : {}),
      });
      if (!id) return;
      setText("");
      setRest("");
      picked.current = [];
      pasted.clear();
      s.open({ kind: "task", id, tab: "detail" });
    } finally {
      setBusy(false);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    if (pasted.onPaste(event)) return;
    const raw = event.clipboardData.getData("text/plain");
    if (!raw.includes("\n")) return;
    event.preventDefault();
    const [first = "", ...more] = raw.replace(/\r\n?/g, "\n").split("\n");
    const box = event.currentTarget;
    const start = box.selectionStart ?? text.length;
    const end = box.selectionEnd ?? text.length;
    setText(`${text.slice(0, start)}${first.trim()}${text.slice(end)}`);
    setRest((current) => [current, more.join("\n").trim()].filter(Boolean).join("\n"));
  };

  const restLines = rest ? rest.split("\n").length : 0;

  return (
    <MentionPopover mention={mention} position="bottom-start">
      <div className={cn("flex min-w-0 items-center gap-2", className)}>
        {leading}
        <PastedImageStrip pasted={pasted} size="sm" className="max-w-[40%]" />
        {restLines > 0 && (
          <button
            type="button"
            aria-label={msg("移除正文")}
            title={rest}
            onClick={() => setRest("")}
            className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md bg-panel-2 px-1.5 text-[11px] text-text-3 hover:bg-hover hover:text-text-1"
          >
            <IconAlignLeft size={12} />
            <span>{msg("{0} 行", restLines)}</span>
          </button>
        )}
        <input
          ref={input}
          value={text}
          disabled={busy}
          onChange={(e) => {
            setText(e.currentTarget.value);
            mention.track();
          }}
          onSelect={mention.track}
          onClick={mention.track}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (mention.onKeyDown(e)) return;
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          className="h-full min-w-0 flex-1 bg-transparent text-text-1 outline-none placeholder:text-text-3"
        />
        {action?.(() => void submit())}
      </div>
    </MentionPopover>
  );
}
