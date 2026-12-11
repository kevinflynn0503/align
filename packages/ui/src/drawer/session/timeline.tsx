import { useRef, useState } from "react";

import { CliMark } from "../../components/brand.js";
import type { Event, Task } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { useReviewOf, useStore } from "../../store.js";

import { DiffCard } from "./diff-card.js";
import { EventView } from "./events/event-view.js";
import { useStickToBottom } from "../../lib/use-stick-to-bottom.js";

/** How many events a conversation renders at once; older ones come in on demand. */
const WINDOW = 200;

/** The conversation itself: newest at the foot, which is where it stays. */
export function Timeline({
  t,
  events: all,
  readOnly = false,
}: {
  t: Task;
  events: Event[];
  readOnly?: boolean;
}) {
  const s = useStore();
  const { agent } = s.helpers.ownerOf(t);
  const review = useReviewOf(t.runId);
  const [shown, setShown] = useState(WINDOW);
  // What the run cost is read in the status bar; it is not part of the reading.
  const events = all.filter((e) => e.kind !== "usage");
  const box = useRef<HTMLDivElement>(null);
  useStickToBottom(box);
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pb-3 pt-3">
      {events.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
          {!readOnly && agent && <CliMark runtime={agent.runtime} size={40} />}
          <p className="text-[15px] font-medium">
            {readOnly
              ? msg("这次运行没有可显示的消息。")
              : msg("{0} 可以帮你做什么？", agent?.name ?? "Agent")}
          </p>
          {!readOnly && (
            <p className="text-[12.5px] leading-[1.6] text-text-3">
              {msg("派发后，{0} 的每一步都会出现在这里。", agent?.name ?? "Agent")}
            </p>
          )}
        </div>
      ) : (
        <>
          {events.length > shown && (
            <button
              type="button"
              onClick={() => setShown((n) => n + WINDOW)}
              className="mx-auto h-7 shrink-0 rounded-md px-3 text-[12px] text-text-3 hover:bg-hover hover:text-text-1"
            >
              {msg("显示更早的 {0} 条", Math.min(WINDOW, events.length - shown))}
            </button>
          )}
          {events.slice(-shown).map((e, i) => (
            <EventView
              key={Math.max(0, events.length - shown) + i}
              e={e}
              live={t.status === "running" && !readOnly}
              readOnly={readOnly}
            />
          ))}
          {/* the review belongs to the latest run, whose events are the tail of the list */}
          {review && review.files.length > 0 && <DiffCard files={review.files} />}
        </>
      )}
    </div>
  );
}
