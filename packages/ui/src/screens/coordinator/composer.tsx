import type { TurnAttachment } from "@align/contracts";
import { IconPaperclip } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "../../lib/cn.js";
import { ComposerModelMenu } from "../../components/composer-runtime-bar.js";
import { ComposerSendButton } from "../../components/composer-send-button.js";
import { QuickActions } from "../../components/quick-actions.js";
import { IconButton } from "../../components/primitives.js";
import type { Agent } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import type { QuickContext, QuickScenario } from "../../lib/quick-actions.js";
import { useStore } from "../../store.js";
import { MentionPopover, useMention } from "../../shell/mention.js";
import { AttachmentStrip, useAttachments } from "../../shell/attachments.js";
import { ReferenceMenu } from "../../shell/reference-menu.js";

/*
 * The coordinator's input: text area on top; along the bottom `@` on the
 * left, the model picker (model, effort, speed) and one
 * round stop/send action on the right. Enter sends, Shift+Enter breaks the
 * line. While a turn runs the person can keep typing: an empty input offers
 * stop, a typed one sends into the running turn. Pasted images and picked
 * files go with the message as attachments, which the agent fetches itself.
 */
export function CoordinatorComposer({
  onSend,
  placeholder,
  disabled = false,
  hint,
  initialText = "",
  onDraftChange,
  agent,
  running = false,
  onStop,
  layout = "box",
  scenario: scenarioOverride,
  quickContext,
  node,
}: {
  /** Resolve false when the Host rejected the turn; the draft stays editable. */
  onSend: (text: string, attachments: TurnAttachment[]) => boolean | void | Promise<boolean | void>;
  placeholder: string;
  disabled?: boolean;
  hint?: string | undefined;
  /** A draft restored from the first-run guide or the last local session. */
  initialText?: string;
  onDraftChange?: (text: string) => void;
  /** Active coordinator Agent for inline model / effort / tier switching. */
  agent?: Agent | undefined;
  /** A coordinator run is running or waiting; an empty input then offers stop. */
  running?: boolean;
  /** Stops the currently running or waiting coordinator run. */
  onStop?: (() => void) | undefined;
  /** `pill` is the one-row floating bar: attach on the left, send on the right. */
  layout?: "box" | "pill";
  /** Which scenario's quick actions sit above the input; the coordinator's by default. */
  scenario?: QuickScenario | undefined;
  quickContext?: QuickContext | undefined;
  /** Node whose own channel and context come first in `@` choices. */
  node?: string | undefined;
}) {
  const [text, setText] = useState(initialText);
  const { windowMode } = useStore();
  // The first-run guide reads materials until a coordinator run is live, then it is building.
  const scenario: QuickScenario =
    scenarioOverride ??
    (windowMode === "guide" ? (running ? "guide-building" : "guide-materials") : "coordinator");
  const attached = useAttachments();
  const picker = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  // A draft handed in from outside (a starter sentence, the guide's brief) lands in the box
  // and takes the cursor, whether the composer was already showing or mounts just after.
  const seenDraft = useRef(initialText);
  const takeFocus = useRef(Boolean(initialText));
  useEffect(() => {
    if (initialText === seenDraft.current) return;
    seenDraft.current = initialText;
    if (initialText) takeFocus.current = true;
    setText((current) => (current === initialText ? current : initialText));
  }, [initialText]);
  useEffect(() => {
    const el = input.current;
    if (!takeFocus.current || !el || el.disabled) return;
    takeFocus.current = false;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [text, initialText]);
  const mention = useMention({
    node,
    text,
    setText: (next) => {
      setText(next);
      onDraftChange?.(next);
    },
    input,
  });
  const insert = (ref: string) => {
    setText((v) => {
      const next = v.endsWith(" ") || v === "" ? `${v}${ref} ` : `${v} ${ref} `;
      onDraftChange?.(next);
      return next;
    });
    input.current?.focus();
  };
  const empty = !text.trim() && attached.files.length === 0;
  const send = () => {
    if (disabled || sending || empty || attached.reading) return;
    const attachments = attached.attachments;
    const payload = text.trim() || msg("见附件");
    setSending(true);
    void Promise.resolve(onSend(payload, attachments))
      .then((accepted) => {
        // The Host reports a rejected send as false. Keep the exact draft and
        // previews so the person can retry or edit it without retyping.
        if (accepted === false) return;
        setText("");
        onDraftChange?.("");
        attached.clear();
      })
      .catch(() => undefined)
      .finally(() => setSending(false));
  };
  const fill = (opening: string) => {
    setText(opening);
    onDraftChange?.(opening);
    takeFocus.current = true;
    const el = input.current;
    if (el && !el.disabled) {
      el.focus();
      el.setSelectionRange(opening.length, opening.length);
    }
  };
  const pill = layout === "pill";
  const textarea = (
    <textarea
      ref={input}
      disabled={disabled || sending}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onDraftChange?.(e.target.value);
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
      placeholder={placeholder}
      className={cn(
        "resize-none bg-transparent text-[13px] leading-[22px] text-text-1 outline-none [field-sizing:content] placeholder:text-text-3",
        pill
          ? "max-h-32 min-h-8 min-w-0 flex-1 px-1.5 py-[5px]"
          : "max-h-40 min-h-[38px] w-full px-3.5 pb-1.5 pt-2.5",
      )}
    />
  );
  const attach = (
    <>
      <ReferenceMenu node={node} onPick={insert} />
      <IconButton
        label={msg("附加文件")}
        disabled={disabled || sending}
        onClick={() => picker.current?.click()}
      >
        <IconPaperclip size={15} />
      </IconButton>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        aria-label={msg("选择要附加的文件")}
        onChange={(event) => {
          void attached.add([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
    </>
  );
  const actions = (
    <>
      <ComposerModelMenu agent={agent} />
      <ComposerSendButton
        running={running}
        empty={empty}
        canSend={!disabled && !sending && !empty}
        onSend={send}
        onStop={onStop}
        hint={hint}
      />
    </>
  );
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {/* A floating pill is just the input: no prompt row above it. */}
      {layout !== "pill" && (
        <QuickActions
          scenario={scenario}
          {...(quickContext ? { context: quickContext } : {})}
          busy={disabled || sending}
          replying={running}
          onSend={(opening) => onSend(opening, [])}
          onFill={fill}
        />
      )}
      <MentionPopover mention={mention}>
        <div
          className={cn(
            "flex flex-col border border-line-2 transition-colors focus-within:border-purple-border",
            // A pill floats over the page, so it sits one step lighter than what it covers.
            pill ? "rounded-[22px] bg-panel-2" : "rounded-xl bg-panel",
          )}
        >
          <AttachmentStrip attached={attached} className="px-3 pt-2.5" />
          {pill ? (
            <div className="flex min-w-0 items-end gap-1 px-2 py-1.5">
              <div className="flex shrink-0 items-center gap-0.5 pb-0.5">{attach}</div>
              {textarea}
              <div className="flex min-w-0 shrink-0 items-center gap-1 pb-0.5">{actions}</div>
            </div>
          ) : (
            <>
              {textarea}
              <div className="flex min-w-0 items-center justify-between gap-2 px-2 pb-2 pt-0.5">
                <div className="flex min-w-0 flex-1 items-center gap-0.5">{attach}</div>
                <div className="flex min-w-0 items-center gap-1">{actions}</div>
              </div>
            </>
          )}
        </div>
      </MentionPopover>
    </div>
  );
}
