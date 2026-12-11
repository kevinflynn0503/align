import { Tooltip } from "@mantine/core";
import { IconArrowUp, IconCheck, IconHelpCircle } from "@tabler/icons-react";
import { useEffect, useState } from "react";

import { Markdown } from "../../../components/markdown.js";
import type { Event } from "../../../data/model.js";
import { cn } from "../../../lib/cn.js";
import { msg } from "../../../lib/i18n.js";
import { useStore } from "../../../store.js";

/**
 * The one place a person answers an agent's question. It offers the question's
 * options and always a free-text answer, because the agent gets the text
 * verbatim and "none of the above" is a real answer. An answered card stays,
 * with the answer and when it was given.
 */
export function AskCard({
  e,
  readOnly = false,
  disabled = false,
  onAnswer,
  className,
}: {
  e: Extract<Event, { kind: "ask" }>;
  readOnly?: boolean;
  disabled?: boolean;
  onAnswer?: (answer: string) => void | boolean | Promise<void | boolean>;
  className?: string;
}) {
  const s = useStore();
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const controlsDisabled = disabled || submitting;

  useEffect(() => {
    setSubmitting(false);
  }, [e.id]);

  const answer = (a: string) => {
    if (controlsDisabled || !a.trim()) return;
    setSubmitting(true);
    const result = onAnswer ? onAnswer(a.trim()) : s.resolve(e.id, a.trim());
    if (result && typeof result === "object" && "then" in result) {
      void result
        .then((ok) => {
          if (ok === false) setSubmitting(false);
        })
        .catch(() => {
          setSubmitting(false);
        });
    }
  };

  const pending = !e.resolved;

  return (
    <div
      className={cn(
        "ml-[34px] flex min-w-0 flex-col overflow-hidden rounded-xl border bg-panel-2",
        pending ? "border-purple-border" : "border-line-1",
        className,
      )}
    >
      {/* Header strip */}
      <div className="flex min-w-0 items-center gap-2 border-b border-line-1 px-3.5 py-2">
        {e.resolved ? (
          <IconCheck size={14} className="shrink-0 text-green" />
        ) : (
          <IconHelpCircle size={14} className="shrink-0 text-purple" />
        )}
        <span
          className={cn(
            "shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium",
            e.resolved ? "bg-tint-green text-green" : "bg-tint-purple text-purple",
          )}
        >
          {e.resolved ? msg("已处理") : msg("等待回答")}
        </span>
        <span className="flex-1" />
        {e.resolvedAt && (
          <span className="shrink-0 font-mono text-[11px] text-text-3">{e.resolvedAt}</span>
        )}
      </div>

      {/* Question body */}
      <div className="flex min-w-0 flex-col gap-2.5 px-3.5 py-3">
        <p
          className="text-[13px] font-semibold leading-snug text-text-1"
          style={{ fontVariationSettings: '"wght" 600' }}
        >
          {e.title}
        </p>

        {e.why.trim() && <Markdown content={e.why.trim()} compact />}
      </div>

      {/* Footer / decision controls */}
      <div className="border-t border-line-1 bg-panel px-3.5 py-2.5">
        {e.resolved ? (
          <p className="flex min-w-0 items-center gap-1.5 text-[12px] text-text-2">
            <IconCheck size={13} className="shrink-0 text-green" />
            <span className="min-w-0 truncate">{e.resolved}</span>
          </p>
        ) : readOnly ? (
          <p className="text-[12px] text-text-3">{msg("这条记录未包含回应。")}</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {(e.options ?? []).map((o) => (
              <button
                key={o}
                type="button"
                disabled={controlsDisabled}
                onClick={() => answer(o)}
                className="flex min-h-8 cursor-pointer items-center gap-2 rounded-lg border border-line-1 bg-panel-2 px-3 py-1.5 text-left text-[12.5px] text-text-1 transition-colors hover:border-line-2 hover:bg-hover"
              >
                {o}
              </button>
            ))}
            {typing || !e.options?.length ? (
              <div className="flex items-end gap-1.5 rounded-lg border border-line-2 bg-panel-2 p-1.5">
                <textarea
                  disabled={controlsDisabled}
                  autoFocus={typing}
                  rows={1}
                  value={text}
                  onChange={(ev) => setText(ev.target.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter" && !ev.shiftKey && !ev.nativeEvent.isComposing) {
                      ev.preventDefault();
                      answer(text);
                    }
                  }}
                  placeholder={msg("用自己的话回答，回车发送")}
                  className="max-h-32 min-h-[28px] flex-1 resize-none bg-transparent px-1.5 py-1 text-[12.5px] leading-[20px] outline-none [field-sizing:content] placeholder:text-text-3"
                />
                <Tooltip label={msg("回答")}>
                  <button
                    type="button"
                    onClick={() => answer(text)}
                    disabled={controlsDisabled || !text.trim()}
                    className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md bg-ink text-on-ink disabled:cursor-default disabled:opacity-25"
                    aria-label={msg("回答")}
                  >
                    <IconArrowUp size={14} stroke={2.2} />
                  </button>
                </Tooltip>
              </div>
            ) : (
              <button
                type="button"
                disabled={controlsDisabled}
                onClick={() => setTyping(true)}
                className="flex h-8 cursor-pointer items-center rounded-lg px-2 text-left text-[12px] text-text-3 hover:bg-hover hover:text-text-1"
              >
                {msg("都不是，我来说…")}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
