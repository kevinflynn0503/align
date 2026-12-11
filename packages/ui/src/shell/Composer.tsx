import { Kbd, Tooltip } from "@mantine/core";
import { IconArrowUp } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import type { Agent } from "../data/model.js";
import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";

import { AgentChip } from "./agent-chip.js";
import { MentionPopover, useMention } from "./mention.js";
import { AttachmentStrip, useAttachments } from "./attachments.js";
import { ReferenceMenu } from "./reference-menu.js";
import type { TurnOverride } from "./turn-override.js";

/*
 * The one composer of the product (32 §12.4): the coordinator screen and the
 * session drawer differ only in who receives the message. Enter sends,
 * Shift+Enter breaks the line, and ⌘⏎ dispatches — that chord is global, so the
 * row only says the key is there when there is something to dispatch.
 */

export function Composer({
  agent,
  agents,
  onAgent,
  onSend,
  placeholder,
  node,
  dispatchHint = false,
  autoFocus = false,
  hint,
  className,
  disabled = false,
  ariaLabel,
}: {
  agent: Agent | undefined;
  agents: Agent[];
  /** Who this turn goes to: `Task.assignee` in a session, the coordinator on its screen. */
  onAgent: (id: string) => void;
  onSend: (text: string, override: TurnOverride) => void | boolean | Promise<void | boolean>;
  placeholder: string;
  /** Node whose context files the `@` menu offers first. */
  node?: string | undefined;
  dispatchHint?: boolean;
  autoFocus?: boolean;
  /** A word about what sending does, when it is not obvious. */
  hint?: string | undefined;
  className?: string | undefined;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [text, setText] = useState("");
  const [override, setOverride] = useState<TurnOverride>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const mention = useMention({ node: node, text, setText, input });
  const attached = useAttachments();
  const empty = !text.trim() && attached.files.length === 0;

  useEffect(() => {
    setOverride({});
  }, [agent?.id]);
  const insert = (ref: string) => {
    setText((v) => (v.endsWith(" ") || v === "" ? `${v}${ref} ` : `${v} ${ref} `));
    input.current?.focus();
  };
  const send = () => {
    if (empty || disabled || sending.current || attached.reading) return;
    const draft = text;
    const attachments = attached.attachments;
    sending.current = true;
    setPending(true);
    setError(null);
    const unlock = () => {
      sending.current = false;
      setPending(false);
    };
    const accepted = (result: void | boolean) => {
      if (result === false) return;
      setText((current) => (current === draft ? "" : current));
      attached.clear();
    };
    const failed = (cause: unknown) =>
      setError(cause instanceof Error ? cause.message : String(cause));
    try {
      const result = onSend(
        draft.trim() || msg("见附件"),
        attachments.length ? { ...override, attachments } : override,
      );
      if (result && typeof result === "object" && "then" in result)
        void result.then(accepted, failed).finally(unlock);
      else {
        accepted(result);
        unlock();
      }
    } catch (cause) {
      failed(cause);
      unlock();
    }
  };
  return (
    <MentionPopover mention={mention}>
      <div
        className={cn(
          "flex flex-col rounded-xl border border-line-2 bg-panel transition-colors focus-within:border-purple-border",
          className,
        )}
      >
        <AttachmentStrip attached={attached} className="px-3 pt-2.5" />
        <textarea
          ref={input}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            mention.track();
          }}
          onSelect={mention.track}
          onClick={mention.track}
          onPaste={(event) => void attached.onPaste(event)}
          onKeyDown={(e) => {
            if (mention.onKeyDown(e)) return;
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.metaKey &&
              !e.ctrlKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              send();
            }
          }}
          rows={1}
          autoFocus={autoFocus}
          placeholder={placeholder}
          aria-label={ariaLabel ?? placeholder}
          disabled={disabled || pending}
          className="max-h-40 min-h-[22px] resize-none bg-transparent px-3.5 pb-1 pt-3 text-[13px] leading-[22px] outline-none [field-sizing:content] placeholder:text-text-3"
        />
        {error && (
          <p role="alert" className="px-3 pb-2 text-[12px] text-red">
            {error}
          </p>
        )}
        <div className="flex items-center gap-1 px-2 pb-2 pt-1">
          <ReferenceMenu node={node} onPick={insert} />
          <span className="min-w-2 flex-1" />
          {hint && <span className="mr-1 truncate text-[11.5px] text-text-3">{hint}</span>}
          <AgentChip
            agent={agent}
            agents={agents}
            onAgent={onAgent}
            override={override}
            onOverride={setOverride}
          />
          {dispatchHint && (
            <span
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap px-1 text-[11px] text-text-4"
              title={msg("派发当前任务")}
            >
              <Kbd size="xs">⌘⏎</Kbd> {msg("派发")}
            </span>
          )}
          <Tooltip label={msg("发送")}>
            <button
              type="button"
              onClick={send}
              disabled={empty || disabled || pending}
              aria-busy={pending}
              className="ml-1 grid size-8 shrink-0 place-items-center rounded-full bg-ink text-on-ink disabled:opacity-25"
              aria-label={msg("发送")}
            >
              <IconArrowUp size={16} stroke={2.2} />
            </button>
          </Tooltip>
        </div>
      </div>
    </MentionPopover>
  );
}
