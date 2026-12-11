import { IconSparkles } from "@tabler/icons-react";

import { Rise } from "../../components/transitions.js";
import { Button } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useSetupStrip } from "../../store.js";

/**
 * A project opened after the first one starts in the workbench; setting it up stays the person's
 * call. A calm card at the top of the project overview says what is missing and what the one
 * action does — not a system banner wedged under the title row.
 */
export function ProjectSetupStrip() {
  const strip = useSetupStrip();
  if (!strip.visible) return null;
  return (
    <Rise>
      <section
        role="status"
        aria-label={msg("搭建项目")}
        className="flex min-w-0 items-center gap-4 rounded-2xl bg-panel-2 px-5 py-4"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-purple-bg text-purple">
          <IconSparkles size={17} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="min-w-0 truncate text-[14px] font-medium text-text-1">
            {msg("这个项目还没有搭好")}
          </div>
          <div className="min-w-0 truncate text-[12.5px] text-text-3">
            {msg("总负责会读一遍仓库，提出频道、任务和成员，你确认后才写入。")}
          </div>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void strip.dismiss()}>
          {msg("暂不")}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => void strip.start()}>
          {msg("让总负责搭建")}
        </Button>
      </section>
    </Rise>
  );
}
