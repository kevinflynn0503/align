import { IconX } from "@tabler/icons-react";
import { AnimatePresence, motion, useReducedMotion, type MotionStyle } from "motion/react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import { duration, ease } from "../../lib/motion.js";
import { JumpToLatest } from "../../components/message-actions.js";
import { useStickState } from "../../lib/use-stick-to-bottom.js";
import { useOnboardingRunIds, useStore } from "../../store.js";
import { CoordinatorTurns, useCoordinatorChat } from "../coordinator/chat.js";
import { ErrorBoundary } from "../../components/error-boundary.js";
import { CoordinatorComposer } from "../coordinator/composer.js";

/*
 * The first-run window: the guide conversation on the left, and on the right
 * the workbench itself, live, in one rounded card floating on the background.
 * Every step the guide confirms is written through the Host, so what the card
 * shows is the product, not a picture of it.
 */

interface GuidePreview {
  /** Keep the sidebar's apps out of the preview until the guide has asked about them. */
  setAppsHidden(hidden: boolean): void;
  /** The guide's way out; the layout offers it at the top of the column while one is set. */
  setExit(exit: (() => void) | null): void;
}
const PreviewContext = createContext<GuidePreview>({
  setAppsHidden: () => {},
  setExit: () => {},
});

/** Registers what "退出引导" does; only a guide that belongs to an open project has one. */
export function useGuideExit(exit: () => void) {
  const preview = useContext(PreviewContext);
  const latest = useRef(exit);
  latest.current = exit;
  useEffect(() => {
    preview.setExit(() => latest.current());
    return () => preview.setExit(null);
  }, [preview]);
}

/** Lets a guide step decide what the live preview shows. */
export function useGuidePreview(appsHidden?: boolean): GuidePreview {
  const preview = useContext(PreviewContext);
  useEffect(() => {
    if (appsHidden !== undefined) preview.setAppsHidden(appsHidden);
  }, [appsHidden, preview]);
  return preview;
}

const EASE = [0.2, 0.7, 0.2, 1] as const;
const GUIDE_WIDTH = 440;

/**
 * Every guide step (front desk, project, and the steps inside a project) swaps through here:
 * the old one fades out, the new one fades in from just below, never a pop.
 */
export function StepSwitch({ id, children }: { id: string; children: ReactNode }) {
  const still = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={id}
        className="flex flex-col"
        initial={{ opacity: 0, y: still ? 0 : 8 }}
        animate={{
          opacity: 1,
          y: 0,
          transition: { duration: still ? 0 : duration.base, ease: ease.standard },
        }}
        exit={{ opacity: 0, transition: { duration: still ? 0 : duration.fast, ease: ease.exit } }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
/**
 * The card's breathing room around the workbench while the guide is open. Kept small: the
 * preview's own rows must still land on the window's titlebar line (see `--chrome-top`).
 */
const FRAME_GAP = 8;

/**
 * The one window frame for both modes. The workbench lives in a single place: with the guide
 * open it is the rounded card on the right, without it the card grows to the whole window and
 * the guide column folds away. Only the frame animates, so the workbench keeps its state.
 */
export function GuideLayout({
  guide,
  workbench,
}: {
  /** The guide's content; null leaves the window to the workbench alone. */
  guide: ReactNode | null;
  workbench: ReactNode | null;
}) {
  const [appsHidden, setAppsHidden] = useState(false);
  const [exit, setExit] = useState<(() => void) | null>(null);
  const [value] = useState<GuidePreview>(() => ({
    setAppsHidden,
    setExit: (next) => setExit(() => next),
  }));
  const project = useStore().project;
  const open = guide !== null;
  const stage = project?.repoRoot ?? "none";
  const guideBody = <StepSwitch id={stage}>{guide}</StepSwitch>;
  const still = useReducedMotion();
  const move = { duration: still ? 0 : 0.34, ease: EASE };
  const fade = { duration: still ? 0 : 0.18, ease: EASE };
  return (
    <PreviewContext.Provider value={value}>
      <div className="flex h-full min-h-0 min-w-0 bg-shell">
        <AnimatePresence initial={false}>
          {open && (
            <motion.section
              key="guide"
              className="relative flex min-h-0 shrink-0 flex-col overflow-hidden"
              initial={{ width: 0 }}
              animate={{ width: GUIDE_WIDTH }}
              exit={{ width: 0 }}
              transition={move}
            >
              <motion.div
                className="flex min-h-0 flex-1 flex-col"
                style={{ width: GUIDE_WIDTH }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: still ? 0 : 0.12 } }}
                transition={fade}
              >
                <div
                  data-titlebar-row
                  className="drag-region flex h-(--titlebar-height) shrink-0 items-center justify-end px-6"
                >
                  {project && exit && (
                    <button
                      type="button"
                      onClick={exit}
                      className="no-drag inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[12px] text-text-3 transition-colors hover:bg-hover hover:text-text-1"
                    >
                      <IconX size={13} />
                      {msg("退出引导")}
                    </button>
                  )}
                </div>
                {project ? (
                  <GuideChat>{guideBody}</GuideChat>
                ) : (
                  <div className="min-h-0 flex-1 overflow-y-auto px-9 pb-16 pt-2">{guideBody}</div>
                )}
              </motion.div>
            </motion.section>
          )}
        </AnimatePresence>
        <motion.section
          className="min-h-0 min-w-0 flex-1"
          aria-label={open ? msg("预览") : undefined}
          initial={false}
          animate={{
            paddingTop: open ? FRAME_GAP : 0,
            paddingBottom: open ? FRAME_GAP : 0,
            paddingRight: open ? FRAME_GAP : 0,
          }}
          transition={move}
        >
          <motion.div
            data-guide-preview={open ? "" : undefined}
            className={cn(
              "relative h-full min-h-0 overflow-hidden bg-shell transition-colors",
              open && "border border-line-1",
              open && "[&_[data-traffic-lights]]:hidden",
              open && appsHidden && "[&_[data-sidebar-section=apps]]:hidden",
            )}
            // The preview starts below the gap and its border; styles.css derives the rows from it.
            style={{ "--chrome-top": open ? `${FRAME_GAP + 1}px` : "0px" } as MotionStyle}
            initial={false}
            animate={{ borderRadius: open ? 16 : 0 }}
            transition={move}
          >
            <WorkbenchStage open={open} workbench={workbench} hasProject={Boolean(project)} />
          </motion.div>
        </motion.section>
      </div>
    </PreviewContext.Provider>
  );
}

/**
 * The guide steps with the conversation under them, and the coordinator's own
 * composer at the foot of the column once there is a coordinator to talk to.
 */
function GuideChat({ children }: { children: ReactNode }) {
  // The same conversation as the coordinator screen, minus onboarding's own planning turns,
  // which the guide already shows as its steps.
  const onboardingRuns = useOnboardingRunIds();
  const { s, coordinator, shown, activeRun, liveRun, pending, send, accept } = useCoordinatorChat({
    exclude: onboardingRuns,
  });
  const box = useRef<HTMLDivElement>(null);
  const { stick, away } = useStickState(box);
  useEffect(() => {
    if (pending) stick();
  }, [pending, stick]);
  return (
    <>
      <div className="relative min-h-0 flex-1">
        <div ref={box} className="h-full overflow-y-auto">
          <div className="flex min-h-full flex-col gap-5 px-9 pb-12 pt-2">
            {children}
            <CoordinatorTurns
              shown={shown}
              liveRunId={liveRun?.id}
              accept={accept}
              retry={(text) => void send(text)}
              layout="flush"
            />
          </div>
        </div>
        <JumpToLatest show={away} onJump={stick} />
      </div>
      {coordinator && (
        <div className="shrink-0 px-6 pb-5">
          <ErrorBoundary className="flex flex-col gap-2">
            <CoordinatorComposer
              onSend={send}
              initialText={s.chatDraft}
              onDraftChange={s.setChatDraft}
              agent={coordinator}
              running={Boolean(activeRun)}
              onStop={activeRun ? () => s.stopRun(activeRun.id) : undefined}
              disabled={Boolean(activeRun?.waiting)}
              placeholder={msg("和 {0} 说点什么", coordinator.name)}
            />
          </ErrorBoundary>
        </div>
      )}
    </>
  );
}

/**
 * The right side of the window. While the guide is open nothing is shown of the workbench, only a
 * calm placeholder; the workbench stays mounted (hidden and inert) so it keeps its state, and
 * fades in, with a slight rise, once the guide is finished or skipped.
 */
function WorkbenchStage({
  open,
  workbench,
  hasProject,
}: {
  open: boolean;
  workbench: ReactNode | null;
  hasProject: boolean;
}) {
  const still = useReducedMotion();
  const hidden = open || !workbench;
  const shell = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = shell.current;
    if (!node) return;
    if (hidden) node.setAttribute("inert", "");
    else node.removeAttribute("inert");
  }, [hidden]);
  return (
    <>
      {workbench && (
        <motion.div
          ref={shell}
          aria-hidden={hidden || undefined}
          className="absolute inset-0"
          initial={false}
          animate={{
            opacity: hidden ? 0 : 1,
            scale: hidden && !still ? 0.985 : 1,
            y: hidden ? 8 : 0,
          }}
          transition={{ duration: still ? 0 : duration.slow, ease: ease.standard }}
          style={{ pointerEvents: hidden ? "none" : "auto" }}
        >
          {workbench}
        </motion.div>
      )}
      <AnimatePresence>
        {hidden && (
          <motion.div
            key="placeholder"
            className="absolute inset-0 grid place-items-center bg-panel px-10"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: still ? 0 : 0.16 } }}
            transition={{ duration: still ? 0 : 0.4, ease: EASE }}
          >
            <div className="flex max-w-[420px] flex-col items-center gap-2 text-center">
              <h2 className="text-[26px] font-medium leading-snug text-text-1">
                {msg("先在左侧完成配置")}
              </h2>
              <p className="text-[13.5px] leading-relaxed text-text-3">
                {hasProject
                  ? msg("搭好项目并写入后，工作台会出现在这里")
                  : msg("选好前台智能体和项目后，工作台会出现在这里")}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
