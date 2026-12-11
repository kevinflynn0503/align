import { Popover } from "@mantine/core";
import {
  IconApps,
  IconBrain,
  IconFile,
  IconFileText,
  IconHash,
  IconMessageReport,
} from "@tabler/icons-react";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";

import type { EditorMention } from "../components/editor/index.js";
import { StatusText } from "../components/primitives.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";

import {
  type Candidate,
  candidateKindLabel,
  useReferenceCandidates,
} from "./reference-candidates.js";

/*
 * Typing `@` in a composer opens the same unified choices the `@` button offers —
 * channels, documents, feedback, files, memories, apps, and tasks, what belongs to
 * the current node first — narrowed by what follows the `@`. Arrow keys move,
 * Enter or Tab takes one, Escape leaves the `@` as typed. The pick replaces the
 * `@word` with the reference.
 */

/** The `@word` right before the caret, when there is one. */
export function tokenAt(text: string, caret: number): { start: number; query: string } | null {
  const match = /(^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  if (!match) return null;
  const query = match[2] ?? "";
  return { start: caret - query.length - 1, query };
}

/** Arrow / Enter / Tab over a candidate list; shared by text inputs and the Markdown body. */
function useCandidateKeys(items: Candidate[], pick: (item: Candidate) => void) {
  const [active, setActive] = useState(0);
  const current = Math.min(active, Math.max(items.length - 1, 0));
  const onKey = (event: {
    key: string;
    shiftKey: boolean;
    isComposing: boolean;
    preventDefault(): void;
  }): boolean => {
    if (event.isComposing || !items.length) return false;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current + step + items.length) % items.length);
      return true;
    }
    if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
      event.preventDefault();
      pick(items[current]!);
      setActive(0);
      return true;
    }
    return false;
  };
  return { active: current, setActive, onKey };
}

type TextBox = HTMLTextAreaElement | HTMLInputElement;

export function useMention({
  node,
  text,
  setText,
  input,
  onPick,
}: {
  node?: string | undefined;
  text: string;
  setText: (text: string) => void;
  input: RefObject<TextBox | null>;
  /** Told about every pick, e.g. to turn picked references into links on submit. */
  onPick?: ((item: Candidate) => void) | undefined;
}) {
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const token = tokenAt(text, caret);
  const open = token !== null && dismissed !== token.start;
  const items = useReferenceCandidates({ node, query: token?.query ?? "", enabled: open });

  const track = () => setCaret(input.current?.selectionStart ?? text.length);

  const pick = (item: Candidate) => {
    if (!token) return;
    const after = text.slice(caret).replace(/^\S*/, "");
    const head = `${text.slice(0, token.start)}${item.ref} `;
    const next = `${head}${after.replace(/^ /, "")}`;
    setText(next);
    onPick?.(item);
    requestAnimationFrame(() => {
      const box = input.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(head.length, head.length);
      setCaret(head.length);
    });
  };
  const keys = useCandidateKeys(open ? items : [], pick);

  /** Handles the key when the list is open; true means the composer must not act on it. */
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): boolean => {
    if (!open || event.nativeEvent.isComposing) return false;
    if (event.key === "Escape") {
      event.preventDefault();
      setDismissed(token.start);
      return true;
    }
    return keys.onKey({
      key: event.key,
      shiftKey: event.shiftKey,
      isComposing: event.nativeEvent.isComposing,
      preventDefault: () => event.preventDefault(),
    });
  };

  return {
    open,
    items,
    active: keys.active,
    pick,
    onKeyDown,
    /** Wire to the textarea's onSelect / onClick / onKeyUp / onChange. */
    track,
    setActive: keys.setActive,
    close: () => token && setDismissed(token.start),
  };
}

export type Mention = ReturnType<typeof useMention>;

function CandidateIcon({ item }: { item: Candidate }) {
  switch (item.kind) {
    case "channel":
      return <IconHash size={14} className="shrink-0 text-purple" />;
    case "doc":
      return <IconFileText size={14} className="shrink-0 text-blue" />;
    case "feedback":
      return <IconMessageReport size={14} className="shrink-0 text-amber" />;
    case "file":
      return <IconFile size={14} className="shrink-0 text-text-3" />;
    case "memory":
      return <IconBrain size={14} className="shrink-0 text-blue" />;
    case "app":
      return <IconApps size={14} className="shrink-0 text-green" />;
    case "task":
      return <span className="shrink-0">{item.status && <StatusText status={item.status} />}</span>;
  }
}

/** The choices as a listbox; the caller keeps focus in its own text box. */
function CandidateList({
  items,
  active,
  setActive,
  pick,
}: {
  items: Candidate[];
  active: number;
  setActive: (index: number) => void;
  pick: (item: Candidate) => void;
}) {
  return (
    <div
      role="listbox"
      aria-label={msg("引用文件或任务")}
      className="flex max-h-[320px] flex-col overflow-y-auto"
    >
      {items.length === 0 ? (
        <p className="flex h-(--row) min-w-0 items-center px-2 text-[12.5px] text-text-3">
          <span className="min-w-0 truncate">{msg("没有匹配的文件或任务")}</span>
        </p>
      ) : (
        items.map((item, index) => (
          <button
            type="button"
            role="option"
            key={`${item.kind}:${item.ref}`}
            aria-selected={index === active}
            onMouseEnter={() => setActive(index)}
            onClick={() => pick(item)}
            className={cn(
              "flex h-(--row) min-w-0 shrink-0 items-center gap-2 rounded-md px-2 text-left text-[12.5px]",
              index === active && "bg-hover",
            )}
          >
            <CandidateIcon item={item} />
            <span
              className={cn(
                "min-w-0 flex-1 truncate",
                item.kind === "file" && "font-mono text-[11.5px]",
              )}
            >
              {item.label}
            </span>
            <span className="shrink-0 whitespace-nowrap rounded bg-panel-2 px-1.5 py-0.5 text-[10.5px] text-text-3">
              {candidateKindLabel(item.kind)}
            </span>
          </button>
        ))
      )}
    </div>
  );
}

/** The list under a composer while an `@word` is being typed. */
export function MentionPopover({
  mention,
  children,
  position = "top-start",
}: {
  mention: Mention;
  children: ReactNode;
  position?: "top-start" | "bottom-start";
}) {
  return (
    <Popover
      opened={mention.open}
      position={position}
      width={380}
      offset={6}
      trapFocus={false}
      returnFocus={false}
      withinPortal
      onClose={mention.close}
    >
      <Popover.Target>{children}</Popover.Target>
      <Popover.Dropdown p={4} onMouseDown={(event) => event.preventDefault()}>
        <CandidateList
          items={mention.items}
          active={mention.active}
          setActive={mention.setActive}
          pick={mention.pick}
        />
      </Popover.Dropdown>
    </Popover>
  );
}

/**
 * The same list for an `@` typed inside a Markdown body. The pick becomes a
 * link: a document or file by its path, everything else by its `@` reference.
 */
export function EditorReferencePopover({
  mention,
  node,
}: {
  mention: EditorMention;
  node?: string | undefined;
}) {
  const items = useReferenceCandidates({ node, query: mention.query });
  const pick = (item: Candidate) => mention.insert(item.label, item.href);
  const keys = useCandidateKeys(items, pick);
  const handler = useRef(keys.onKey);
  handler.current = keys.onKey;
  const { keys: slot } = mention;
  useEffect(() => {
    slot.current = (event) => handler.current(event);
    return () => {
      slot.current = null;
    };
  }, [slot]);
  return (
    <Popover
      opened
      position="bottom-start"
      width={380}
      offset={4}
      trapFocus={false}
      returnFocus={false}
      withinPortal
      onClose={mention.dismiss}
    >
      <Popover.Target>
        <span
          aria-hidden
          className="pointer-events-none absolute size-0"
          style={{ left: mention.left, top: mention.top }}
        />
      </Popover.Target>
      <Popover.Dropdown p={4} onMouseDown={(event) => event.preventDefault()}>
        <CandidateList items={items} active={keys.active} setActive={keys.setActive} pick={pick} />
      </Popover.Dropdown>
    </Popover>
  );
}
