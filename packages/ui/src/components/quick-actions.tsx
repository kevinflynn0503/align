import { Menu } from "@mantine/core";
import { IconDots } from "@tabler/icons-react";
import { motion } from "motion/react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  quickActionsFor,
  quickPrompt,
  STEERS_RUNNING,
  type QuickAction,
  type QuickContext,
  type QuickScenario,
} from "../lib/quick-actions.js";
import { msg } from "../lib/i18n.js";
import { fadeIn, useQuiet } from "../lib/motion.js";
import { useStore } from "../store.js";
import { Chip } from "./primitives.js";

/** At most this many buttons sit in the row; the rest wait under 更多. */
const VISIBLE = 4;
const GAP = 6;

// The row introduces itself once per session with a soft fade; later mounts are still.
let introduced = false;

/**
 * The scenario's quick actions, one quiet row above a composer. The component
 * only reads the registry and reports what was picked: `onSend` posts the
 * prompt through the composer's own send path, `onFill` puts its opening in
 * the input. It never owns the input.
 */
export function QuickActions({
  scenario,
  context = { undispatched: 0, blocked: 0 },
  busy,
  replying,
  onSend,
  onFill,
}: {
  scenario: QuickScenario;
  context?: QuickContext;
  /** The input itself is locked (sending, or waiting on a card): buttons stay visible but cannot be pressed. */
  busy: boolean;
  /** The agent is replying: the same, except where a running build may still be steered. */
  replying: boolean;
  onSend: (text: string) => unknown;
  onFill: (text: string) => void;
}) {
  const s = useStore();
  const language = s.project?.language ?? "zh";
  const actions = quickActionsFor(scenario, context);
  const [sending, setSending] = useState(false);
  const quiet = useQuiet();
  const animate = useRef(!introduced);
  introduced = true;
  // A narrow composer (a side pane) shows as many as fit whole; the rest join 更多.
  const row = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(VISIBLE);
  const labels = actions.map((a) => a.label).join("|");
  useLayoutEffect(() => {
    const el = row.current;
    const measure = ruler.current;
    if (!el || !measure) return;
    const update = () => {
      const widths = Array.from(measure.children, (c) => (c as HTMLElement).offsetWidth);
      const more = widths.pop() ?? 0;
      const room = el.clientWidth;
      if (!room) return setFit(VISIBLE);
      let n = 0;
      let used = 0;
      while (n < Math.min(VISIBLE, widths.length)) {
        const next = used + (n ? GAP : 0) + widths[n]!;
        const needsMore = n + 1 < widths.length;
        if (next + (needsMore ? GAP + more : 0) > room) break;
        used = next;
        n += 1;
      }
      setFit(n);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [labels]);
  if (actions.length === 0) return null;
  // A running build can still be steered; every other scenario waits for the reply.
  const blocked = sending || busy || (replying && !STEERS_RUNNING.has(scenario));
  const press = (action: QuickAction) => {
    if (blocked) return;
    const text = quickPrompt(action, language);
    if (action.kind === "fill") return onFill(text);
    setSending(true);
    void Promise.resolve(onSend(text))
      .catch(() => undefined)
      .finally(() => setSending(false));
  };
  const shown = actions.slice(0, fit);
  const rest = actions.slice(fit);
  return (
    <motion.div
      role="group"
      aria-label={msg("快捷操作")}
      variants={fadeIn}
      initial={animate.current && !quiet ? "hidden" : false}
      animate="visible"
      ref={row}
      className="relative flex min-w-0 items-center gap-1.5 overflow-hidden"
    >
      <div
        ref={ruler}
        aria-hidden
        className="pointer-events-none invisible absolute left-0 top-0 flex gap-1.5"
      >
        {actions.map((action) => (
          <Chip key={action.id} tabIndex={-1}>
            {msg(action.label)}
          </Chip>
        ))}
        <Chip tabIndex={-1} icon={<IconDots size={14} />}>
          {msg("更多")}
        </Chip>
      </div>
      {shown.map((action) => (
        <Chip key={action.id} disabled={blocked} onClick={() => press(action)}>
          {msg(action.label)}
        </Chip>
      ))}
      {rest.length > 0 && (
        <Menu position="top-start" withinPortal>
          <Menu.Target>
            <Chip disabled={blocked} icon={<IconDots size={14} />}>
              {msg("更多")}
            </Chip>
          </Menu.Target>
          <Menu.Dropdown>
            {rest.map((action) => (
              <Menu.Item key={action.id} disabled={blocked} onClick={() => press(action)}>
                {msg(action.label)}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      )}
    </motion.div>
  );
}

/** What the channel's preconditions look at: its own tasks, children of nested nodes included. */
export function useChannelQuickContext(channelId: string): QuickContext {
  const s = useStore();
  return useMemo(() => {
    const ids = new Set([channelId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of s.nodes)
        if (n.parent && ids.has(n.parent) && !ids.has(n.id)) {
          ids.add(n.id);
          grew = true;
        }
    }
    const tasks = s.tasks.filter((t) => ids.has(t.node));
    return {
      undispatched: s.pendingUnder(channelId).length,
      blocked: tasks.filter((t) => t.status === "waiting" || t.interrupted).length,
    };
    // `s` is rebuilt every render; the data it carries is what decides
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.nodes, s.tasks, channelId]);
}
