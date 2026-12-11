import { INHERIT_SOURCES, resolvePlanning, type InheritSource } from "@align/contracts";

import { Chip } from "../../components/layout.js";
import { Segment } from "../../components/primitives.js";
import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";

import { ROW } from "./row.js";

const SOURCE_LABELS: Record<InheritSource, () => string> = {
  docs: () => msg("文档"),
  todo: () => msg("代码里的 TODO"),
  git: () => msg("提交记录与分支"),
  claude: () => "Claude Code",
  codex: () => "Codex",
  gemini: () => "Gemini",
  kiro: () => "Kiro",
  opencode: () => "OpenCode",
};

/**
 * Where the coordinator reads existing material from, and whether an accepted
 * proposal starts on its own (`planning:` in project.yaml).
 */
export function PlanningSettings() {
  const s = useStore();
  const p = s.project;
  if (!p) return null;
  const planning = resolvePlanning(p);
  const set = (patch: NonNullable<NonNullable<typeof p>["planning"]>) =>
    s.updateProject({ planning: patch });
  return (
    <>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("从已有材料继承")}</p>
          <p className="text-[11.5px] text-text-3">
            {msg("只读本仓库的材料，交给总负责当线索；对话只读标题和你最后几句话")}
          </p>
        </div>
        <div className="flex min-w-0 flex-wrap justify-end gap-1.5">
          {INHERIT_SOURCES.map((source) => {
            const on = planning.inherit.sources.includes(source);
            return (
              <Chip
                key={source}
                active={on}
                aria-pressed={on}
                onClick={() =>
                  set({
                    inherit: {
                      sources: on
                        ? planning.inherit.sources.filter((x) => x !== source)
                        : [...planning.inherit.sources, source],
                    },
                  })
                }
              >
                {SOURCE_LABELS[source]()}
              </Chip>
            );
          })}
        </div>
      </div>
      <div className={ROW}>
        <div className="min-w-0">
          <p>{msg("接受提案后自动开始")}</p>
          <p className="text-[11.5px] text-text-3">
            {msg("只开始没有前置、且有负责人的任务；默认由你决定何时开始")}
          </p>
        </div>
        <Segment
          value={planning.autoDispatch ? "on" : "off"}
          onChange={(v) => set({ autoDispatch: v === "on" })}
          items={[
            { value: "off", label: msg("手动") },
            { value: "on", label: msg("自动") },
          ]}
        />
      </div>
    </>
  );
}
