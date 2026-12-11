import { useState } from "react";

import { CliMark } from "../../components/brand.js";
import { Button } from "../../components/primitives.js";
import { RuntimeStatusWord, firstClassRuntimes } from "../../components/runtime-lines.js";
import type { Runtime } from "../../data/model.js";
import { msg } from "../../lib/i18n.js";
import { frontDeskDefaults, rankedRuntimes, useFrontDesk, useStore } from "../../store.js";
import { AgentModelPicker } from "../../components/pickers/agent-model-picker.js";
import { Card, Title } from "./guide.js";
import { RuntimeHelp } from "./pick-agent.js";

/*
 * Step one (onboarding.md §2.1): which CLI is the front desk — the coordinator every new project
 * starts with. Detection has usually finished by the time this shows, so the page is one card
 * with the recommendation and two buttons.
 */

export function FrontDeskStep() {
  const s = useStore();
  const desk = useFrontDesk();
  const all = firstClassRuntimes(s.runtimes).filter((runtime) => runtime.kind !== "oneshot");
  const ready = rankedRuntimes(all);
  // Installed but unusable (signed out, too old) leads; with nothing installed, offer the first two to install.
  const installedOnly = all.filter((runtime) =>
    ["unauthenticated", "outdated", "error"].includes(runtime.status),
  );
  const others = installedOnly.length
    ? installedOnly
    : all.filter((runtime) => runtime.status === "missing").slice(0, 2);
  const detecting = all.some((runtime) => runtime.status === "unprobed");
  const [rechecking, setRechecking] = useState(false);
  const [pick, setPick] = useState<{ runtime: string; model: string; effort: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = ready[0];
  const chosen =
    pick && ready.some((runtime) => runtime.id === pick.runtime)
      ? pick
      : first
        ? frontDeskDefaults(first)
        : null;
  const runtime = ready.find((entry) => entry.id === chosen?.runtime);
  const reviewer = runtime ? ready.find((entry) => entry.id !== runtime.id) : undefined;

  const recheck = async () => {
    setRechecking(true);
    try {
      await s.probeRuntimes(
        all.filter((entry) => entry.status !== "ready").map((entry) => entry.id),
        { silent: true },
      );
    } finally {
      setRechecking(false);
    }
  };
  const save = async () => {
    if (!chosen) return;
    setSaving(true);
    setError(null);
    try {
      await desk.save(chosen);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSaving(false);
    }
  };

  const unavailable = (list: readonly Runtime[]) =>
    list.map((entry) => (
      <div key={entry.id} className="flex min-w-0 flex-col gap-1.5 px-2.5 py-2">
        <div className="flex min-w-0 items-center gap-2.5 text-[13px] text-text-2">
          <CliMark runtime={entry.id} size={15} />
          <span className="min-w-0 flex-1 truncate">{entry.name}</span>
          <RuntimeStatusWord status={entry.status} />
        </div>
        <div className="pl-[25px]">
          <RuntimeHelp runtime={entry} />
        </div>
      </div>
    ));
  const recheckButton = (
    <Button
      variant="ghost"
      size="sm"
      disabled={rechecking || detecting}
      onClick={() => void recheck()}
    >
      {rechecking || detecting ? msg("检测中") : msg("重新检测")}
    </Button>
  );

  return (
    <div className="flex flex-col gap-5">
      <Title
        title={msg("选一个前台智能体")}
        line={msg("它面对你，拆分并派发工作。以后每个项目都用它。")}
      />
      {runtime && chosen ? (
        <Card
          label={msg("前台智能体")}
          actions={
            <Button variant="primary" size="sm" disabled={saving} onClick={() => void save()}>
              {msg("用这个")}
            </Button>
          }
        >
          <div className="flex min-w-0 flex-col gap-2.5 px-2.5 py-2">
            {runtime.id === first?.id && (
              <p className="min-w-0 truncate text-[12.5px] text-text-3">
                {msg("推荐 {0}，已登录，可以直接用", runtime.name)}
              </p>
            )}
            <AgentModelPicker
              className="self-start"
              value={chosen}
              runtimes={[...ready, ...all.filter((entry) => !ready.includes(entry))]}
              onChange={setPick}
              renderUnavailable={(entry) => (
                <>
                  <RuntimeHelp runtime={entry} />
                  <div className="flex">{recheckButton}</div>
                </>
              )}
            />
          </div>
        </Card>
      ) : (
        <Card label={msg("前台智能体")} actions={recheckButton}>
          {detecting ? (
            <p className="px-2.5 py-2 text-[12.5px] text-text-3">
              {msg("正在检测这台电脑上的 CLI")}
            </p>
          ) : others.length === 0 ? (
            <p className="px-2.5 py-2 text-[12.5px] text-text-3">
              {msg("还没有找到可用的 CLI。安装并登录一个后重新检测。")}
            </p>
          ) : (
            unavailable(others)
          )}
        </Card>
      )}
      {reviewer && (
        <p className="px-1 text-[12px] text-text-3">{msg("审查会自动交给 {0}", reviewer.name)}</p>
      )}
      {error && (
        <p role="alert" className="break-words px-1 text-[12px] text-red">
          {error}
        </p>
      )}
    </div>
  );
}
