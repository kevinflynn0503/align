// Derived from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7
// packages/views/onboarding/onboarding-flow.tsx (one flow and explicit, confirmed exits).
// Align's own form: a conversation with the coordinator beside a live preview of the
// workbench (design: .work/project/onboarding.md). The Host receipt still owns every step.
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { CliMark } from "../../components/brand.js";
import { Button, Segment } from "../../components/primitives.js";
import { firstClassRuntimes } from "../../components/runtime-lines.js";
import { msg } from "../../lib/i18n.js";
import {
  historyToolName,
  recommendFrontDesk,
  useFrontDesk,
  useOnboardingFlow,
  useStore,
} from "../../store.js";
import { Loading } from "../first-run/index.js";
import { FrontDeskStep } from "./front-desk.js";
import { FlowError, runOnboardingAction, type OnboardingUiFlow } from "./flow-shared.js";
import { AddTag, Card, Check, Option, StepBar, Tag, Title } from "./guide.js";
import { StepSwitch, useGuideExit, useGuidePreview } from "./guide-layout.js";
import { nextName } from "./pick-agent.js";
import { RunProgress } from "./run-progress.js";
import { TeamCard, proposeTeam, type Member } from "./team.js";

export { runOnboardingAction, type OnboardingUiFlow } from "./flow-shared.js";

export function Onboarding() {
  const s = useStore();
  const desk = useFrontDesk();
  const controller = useOnboardingFlow(firstClassRuntimes(s.runtimes));
  useGuideExit(() => runOnboardingAction(controller.skipConfig()));
  if (!controller.draft || desk.loading)
    return controller.error ? <FlowError flow={controller} /> : <Loading />;
  const flow = { ...controller, draft: controller.draft };
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup>
        <ProjectSetup flow={flow} desk={desk} />
      </LayoutGroup>
    </MotionConfig>
  );
}

const STEPS = () => [msg("读材料"), msg("搭建"), msg("确认")];

function ProjectSetup({
  flow,
  desk,
}: {
  flow: OnboardingUiFlow;
  desk: ReturnType<typeof useFrontDesk>;
}) {
  const s = useStore();
  const end = useRef<HTMLDivElement>(null);
  const root = s.project?.repoRoot ?? null;
  const coordinator = s.helpers.agentById(
    flow.draft.coordinatorAgentId ?? s.project?.coordinatorId,
  );
  /*
   * Switching projects keeps the guide open, and the guide then shows that project's own state:
   * one that already has its team is not set up again, it is shown as ready.
   */
  const flowRecord = flow.receipt?.flow;
  const configured =
    s.agents.some((agent) => !agent.archived) &&
    !flow.draft.intro &&
    (Boolean(flowRecord?.configurationCompleted || flowRecord?.dismissed) ||
      // a team made elsewhere, with the guide never moved past its first step
      (flow.step === "welcome" && !flow.draft.coordinatorAgentId));
  useGuidePreview(true);

  // The front desk is the coordinator of every new project: nothing is asked here.
  const wanted = desk.config ?? (desk.supported ? null : recommendFrontDesk(flow.readyRuntimes));
  const wantedReady = Boolean(wanted && flow.readyRuntimes.some((r) => r.id === wanted.runtime));
  const detecting = flow.scan.probing || flow.primaryRuntimes.some((r) => r.status === "unprobed");
  const needsDesk =
    !coordinator &&
    !configured &&
    ((desk.supported && !desk.config) || (!detecting && !wantedReady));
  const creates = Boolean(wanted && wantedReady && !coordinator && !configured);
  const latest = useRef({ flow, wanted, taken: s.agents.map((agent) => agent.name) });
  latest.current = { flow, wanted, taken: s.agents.map((agent) => agent.name) };
  const created = useRef<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const { flow: current, wanted: config, taken } = latest.current;
    if (!creates || !config || !root || created.current === `${root}:${attempt}`) return;
    created.current = `${root}:${attempt}`;
    runOnboardingAction(
      // The project's lead starts from the front desk's CLI and model but is its own Agent:
      // it takes the next free name, never the front desk's.
      current.connect(config.runtime, nextName([...taken, config.name || "Ada"]), {
        ...(config.model ? { model: config.model } : {}),
        effort: config.effort,
      }),
    );
  }, [creates, root, attempt]);

  const started = flow.bootstrap.requestId !== null;
  const accepted = Boolean(flow.receipt?.firstAcceptedWork);
  const [reviewing, setReviewing] = useState(false);
  const hasPlan = Boolean(flow.bootstrap.plan);
  const phase = !started ? 0 : (reviewing && hasPlan) || accepted ? 2 : 1;
  useEffect(() => {
    if (accepted) flow.showAcceptedWork();
    // the preview follows what was just written
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accepted]);
  useEffect(() => {
    const t = setTimeout(
      () => end.current?.scrollIntoView({ behavior: "smooth", block: "end" }),
      60,
    );
    return () => clearTimeout(t);
  }, [phase, flow.bootstrap.requestId, hasPlan]);

  const stage = configured ? "ready" : needsDesk ? "desk" : !coordinator ? "creating" : "steps";
  return (
    <StepSwitch id={stage}>
      <ProjectStage
        stage={stage}
        flow={flow}
        setAttempt={setAttempt}
        phase={phase}
        end={end}
        setReviewing={setReviewing}
      />
    </StepSwitch>
  );
}

function ProjectStage({
  stage,
  flow,
  setAttempt,
  phase,
  end,
  setReviewing,
}: {
  stage: string;
  flow: OnboardingUiFlow;
  setAttempt: (update: (n: number) => number) => void;
  phase: number;
  end: React.RefObject<HTMLDivElement | null>;
  setReviewing: (value: boolean) => void;
}) {
  const s = useStore();
  if (stage === "ready")
    return (
      <div className="flex flex-col gap-5">
        <Title title={msg("{0} 已就绪", s.project?.name ?? "")} />
        <div className="flex items-center gap-1.5">
          <Button variant="primary" onClick={() => runOnboardingAction(flow.finishConfig("board"))}>
            {msg("进入工作台")}
          </Button>
          <Button variant="ghost" onClick={() => void s.restartOnboarding().catch(() => undefined)}>
            {msg("重新搭建")}
          </Button>
        </div>
      </div>
    );
  if (stage === "desk") return <FrontDeskStep />;
  if (stage === "creating")
    return (
      <div className="flex flex-col gap-5">
        <Title title={s.project?.name ?? ""} line={msg("创建中…")} />
        {flow.error && (
          <div role="alert" className="flex items-center gap-3 text-[12px] text-red">
            <p className="min-w-0 flex-1 break-words">{flow.error}</p>
            <Button variant="ghost" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              {msg("重试")}
            </Button>
          </div>
        )}
      </div>
    );
  const existing = flow.repoKind === "existing";
  return (
    <div className="flex flex-col gap-5">
      <StepBar steps={STEPS()} current={phase} />
      <AnimatePresence mode="wait" initial={false}>
        {phase === 0 && (
          <motion.div
            key="read"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            className="flex flex-col gap-5"
          >
            <MaterialsStep flow={flow} existing={existing} />
          </motion.div>
        )}
        {phase === 1 && (
          <motion.div
            key="build"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            className="flex flex-col gap-5"
          >
            <Title title={msg("正在搭建")} />
            <RunProgress flow={flow} existing={existing} />
            <div className="flex justify-end">
              <Button
                variant="primary"
                disabled={!flow.bootstrap.plan || flow.bootstrap.isLive}
                onClick={() => setReviewing(true)}
              >
                {msg("下一步")}
              </Button>
            </div>
          </motion.div>
        )}
        {phase === 2 && (
          <motion.div
            key="confirm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            className="flex flex-col gap-5"
          >
            <ConfirmStep flow={flow} onRetry={() => setReviewing(false)} />
          </motion.div>
        )}
      </AnimatePresence>
      <FlowError flow={flow} />
      <div ref={end} />
    </div>
  );
}

/* ── 读材料 ─────────────────────────────────────────────────────── */

type Start = "read" | "goal";

/**
 * 读材料. Two starting points, switchable at any time and both kept while switching: reading the
 * repository (an existing codebase is the recommendation) or saying what to make (an empty one).
 */
function MaterialsStep({ flow, existing }: { flow: OnboardingUiFlow; existing: boolean }) {
  const s = useStore();
  const recommended: Start = existing ? "read" : "goal";
  const [chosen, setChosen] = useState<Start | null>(null);
  const [unticked, setUnticked] = useState<string[]>([]);
  const start = chosen ?? recommended;
  const name = s.project?.name ?? "";
  const lead = s.helpers.agentById(flow.draft.coordinatorAgentId ?? s.project?.coordinatorId);
  return (
    <>
      {start === "read" ? (
        <Title
          title={msg("先读一遍 {0}", name)}
          line={msg("勾选总负责可以读的材料，只读，不改动仓库。")}
        />
      ) : (
        <Title title={msg("想做什么？")} line={msg("说一句话，总负责会据此搭好频道和任务。")} />
      )}
      <div className="flex min-w-0 items-center gap-3">
        <Segment
          value={start}
          onChange={setChosen}
          items={[
            { value: "read", label: msg("读仓库") },
            { value: "goal", label: msg("先说目标") },
          ]}
        />
        {flow.repoKind && (
          <span className="min-w-0 truncate text-[12px] text-text-3">
            {existing
              ? msg("检测到这个仓库已有内容，推荐先读仓库")
              : msg("这个仓库还没有内容，推荐先说目标")}
          </span>
        )}
      </div>
      {start === "read" ? (
        <SourcesCard
          flow={flow}
          unticked={unticked}
          toggle={(id) =>
            setUnticked((list) =>
              list.includes(id) ? list.filter((x) => x !== id) : [...list, id],
            )
          }
        />
      ) : (
        <RequestCard flow={flow} />
      )}
      {lead && (
        <p className="min-w-0 truncate px-1 text-[12px] text-text-3">
          {msg(
            "总负责是 {0}（{1}），来自前台智能体；之后可以在小队里更换。",
            lead.name,
            historyToolName(lead.runtime),
          )}
        </p>
      )}
    </>
  );
}

/** Everything the coordinator may read is ticked to begin with, and every row can be unticked. */
function SourcesCard({
  flow,
  unticked,
  toggle,
}: {
  flow: OnboardingUiFlow;
  unticked: readonly string[];
  toggle: (id: string) => void;
}) {
  const rows = [
    { id: "docs", label: msg("文档"), runtime: undefined, trailing: undefined },
    { id: "git", label: msg("提交记录"), runtime: undefined, trailing: undefined },
    ...flow.conversations.map((entry) => ({
      id: entry.tool as string,
      label: msg("{0} 对话", historyToolName(entry.tool)),
      runtime: entry.tool as string | undefined,
      trailing: msg("{0} 段", entry.count),
    })),
  ];
  const picked = rows.map((row) => row.id).filter((id) => !unticked.includes(id));
  return (
    <Card
      label={msg("读取")}
      actions={
        <Button
          variant="primary"
          size="sm"
          disabled={flow.saving}
          onClick={() => runOnboardingAction(flow.buildWorkspace(picked))}
        >
          {msg("下一步")}
        </Button>
      }
    >
      <Option on disabled lead={<Check on />} role="checkbox">
        {msg("代码")}
      </Option>
      {rows.map((row) => (
        <Option
          key={row.id}
          role="checkbox"
          on={picked.includes(row.id)}
          onClick={() => toggle(row.id)}
          lead={<Check on={picked.includes(row.id)} />}
          trailing={row.trailing}
        >
          {row.runtime && <CliMark runtime={row.runtime} size={14} />}
          {row.label}
        </Option>
      ))}
    </Card>
  );
}

function RequestCard({ flow }: { flow: OnboardingUiFlow }) {
  const text = flow.draft.briefText;
  // The goal shapes a plan of channels and tasks; one task only is a choice, not the default.
  const [onlyOne, setOnlyOne] = useState(false);
  return (
    <Card
      label={msg("第一件事")}
      actions={
        <Button
          variant="primary"
          size="sm"
          disabled={!text.trim() || flow.saving}
          onClick={() =>
            runOnboardingAction(
              flow.startFirstRun(text, false, onlyOne ? "first_work" : "project_plan"),
            )
          }
        >
          {msg("下一步")}
        </Button>
      }
    >
      <textarea
        aria-label={msg("想做什么？")}
        rows={3}
        value={text}
        onChange={(e) => flow.updateDraft({ briefText: e.currentTarget.value })}
        placeholder={msg("比如：做一个相册首页，按月份分组")}
        className="mx-1 w-[calc(100%-8px)] resize-none rounded-lg bg-block px-3 py-2 text-[13.5px] leading-relaxed text-text-1 outline-none placeholder:text-text-4"
      />
      <Option
        role="checkbox"
        on={onlyOne}
        onClick={() => setOnlyOne((value) => !value)}
        lead={<Check on={onlyOne} />}
      >
        {msg("只先做这一项，不要拆成频道和多项任务")}
      </Option>
    </Card>
  );
}

/* ── 确认 ───────────────────────────────────────────────────────── */

/** The proposal and its agents, editable; nothing is written until 写入并开始. */
function ConfirmStep({ flow, onRetry }: { flow: OnboardingUiFlow; onRetry: () => void }) {
  const s = useStore();
  const plan = flow.bootstrap.plan;
  const written = flow.receipt?.firstAcceptedWork ?? null;
  const channels = useMemo(() => plan?.nodes ?? [], [plan]);
  const [areaIds, setAreaIds] = useState(() => channels.map((n) => n.id));
  const [taskIds, setTaskIds] = useState(() =>
    (plan?.items ?? []).map((it, i) => it.id ?? String(i)),
  );
  const [edits, setEdits] = useState<Record<string, Partial<Member>>>({});
  const [busy, setBusy] = useState(false);
  const toggle = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  const items = plan?.items ?? [];
  const kept = items.filter(
    (it, i) =>
      taskIds.includes(it.id ?? String(i)) &&
      (areaIds.includes(it.node) || !channels.some((c) => c.id === it.node)),
  );
  const lead = s.helpers.agentById(flow.draft.coordinatorAgentId ?? s.project?.coordinatorId);
  const taken = s.agents.map((a) => a.name);
  const teamChannels = plan
    ? channels.filter((c) => areaIds.includes(c.id))
    : (written?.areas ?? []).filter((a) => a.id !== s.project?.id);
  const team = useMemo(
    () =>
      proposeTeam(teamChannels, flow.readyRuntimes, lead?.runtime, taken).map((member) => ({
        ...member,
        ...edits[member.key],
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [areaIds, plan, written, flow.readyRuntimes, lead?.runtime, edits],
  );
  const write = async () => {
    setBusy(true);
    try {
      const view =
        plan && !written
          ? await flow.acceptPlan({
              areaIds,
              taskIds: kept.map((it) => it.id).filter((id): id is string => Boolean(id)),
            })
          : null;
      const areas = view?.state?.firstAcceptedWork?.areas ?? written?.areas ?? [];
      const realId = (id: string) =>
        areas.find((a) => a.id === id)?.id ??
        areas.find((a) => a.title === channels.find((c) => c.id === id)?.title)?.id ??
        id;
      if (team.length) {
        const saved = await s.createChannelAgents(
          team.map(({ name, role, runtime, model, effort, channelIds }) => ({
            name,
            role,
            runtime,
            model,
            effort,
            channelIds: channelIds.map(realId),
          })),
        );
        if (!saved.length) return;
      }
      await flow.finishAndStart();
    } catch {
      // The controller keeps the reason in its own state, shown under the step.
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Title title={msg("确认后写入")} line={msg("不需要的先去掉，写入后就开始。")} />
      {plan && (
        <Card label={msg("工作提议")}>
          {channels.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-2.5 py-2">
              {channels.map((c) =>
                areaIds.includes(c.id) ? (
                  <Tag key={c.id} onRemove={() => setAreaIds(toggle(areaIds, c.id))}>
                    # {c.title}
                  </Tag>
                ) : (
                  <AddTag key={c.id} onClick={() => setAreaIds(toggle(areaIds, c.id))}>
                    {c.title}
                  </AddTag>
                ),
              )}
            </div>
          )}
          {items.map((it, i) => {
            const id = it.id ?? String(i);
            const on =
              taskIds.includes(id) &&
              (areaIds.includes(it.node) || !channels.some((c) => c.id === it.node));
            return (
              <Option
                key={id}
                role="checkbox"
                on={on}
                onClick={() => setTaskIds(toggle(taskIds, id))}
                lead={<Check on={on} />}
                trailing={`# ${it.nodeTitle}`}
              >
                {it.title}
              </Option>
            );
          })}
        </Card>
      )}
      {team.length > 0 && (
        <TeamCard
          team={team}
          runtimes={flow.readyRuntimes}
          onChange={(key, patch) =>
            setEdits((all) => ({ ...all, [key]: { ...all[key], ...patch } }))
          }
        />
      )}
      <div className="flex items-center justify-end gap-1.5">
        {plan && (
          <Button
            variant="ghost"
            disabled={busy || flow.saving}
            onClick={() => runOnboardingAction(flow.retryProposal().then(onRetry))}
          >
            {msg("重新整理")}
          </Button>
        )}
        <Button
          variant="primary"
          disabled={
            busy || flow.saving || (Boolean(plan) && areaIds.length === 0 && kept.length === 0)
          }
          onClick={() => void write()}
        >
          {msg("写入并开始")}
        </Button>
      </div>
    </>
  );
}
