import { Loader } from "@mantine/core";
import { useEffect, useState } from "react";
import { MotionConfig } from "motion/react";

import { msg } from "../../lib/i18n.js";
import { Button } from "../../components/primitives.js";
import { useFrontDesk, useStore } from "../../store.js";

import { FrontDeskStep } from "../onboarding/front-desk.js";
import { StepSwitch } from "../onboarding/guide-layout.js";
import { Title } from "../onboarding/guide.js";
import { OpenPanel } from "./open-panel.js";

// Entry layout adapted from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7,
// packages/views/onboarding/components/step-shell.tsx. Attribution: third_party/multica.
// This entry only chooses a repository; context, connection and first work follow in one flow.

export function Loading() {
  const s = useStore();
  const [epoch, setEpoch] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    setTimedOut(false);
    const timer = window.setTimeout(() => setTimedOut(true), 5000);
    return () => window.clearTimeout(timer);
  }, [epoch]);
  return (
    <div className="grid h-full place-items-center">
      <div className="flex max-w-[420px] flex-col items-center gap-3 px-6 text-center">
        <Loader size="sm" color="gray" />
        {(timedOut || s.lastError) && (
          <>
            <p
              role={s.lastError ? "alert" : "status"}
              className="text-[13px] leading-relaxed text-text-3"
            >
              {s.lastError ?? msg("Host 仍在准备，请稍后重试连接。")}
            </p>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => {
                setEpoch((value) => value + 1);
                s.retry();
              }}
            >
              {msg("重试连接")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * No project yet: the front desk first (until one is chosen), then the first project.
 * A second or later project starts at the project list, the front desk already being set.
 */
export function FirstRun() {
  const desk = useFrontDesk();
  return (
    <MotionConfig reducedMotion="user">
      {desk.loading ? null : desk.supported && !desk.config ? (
        <StepSwitch id="front-desk">
          <FrontDeskStep />
        </StepSwitch>
      ) : (
        <StepSwitch id="project">
          <div className="flex flex-col gap-5">
            <Title title={msg("选一个项目")} line={msg("总负责会先读一遍，再帮你搭好工作空间。")} />
            <OpenPanel />
          </div>
        </StepSwitch>
      )}
    </MotionConfig>
  );
}
