import type {
  ExecutionInputComponentRevision,
  SupervisionEvidence,
  SupervisionSnapshot,
} from "@align/contracts";
import { IconArrowRight } from "@tabler/icons-react";

import { msg, useLang } from "../../lib/i18n.js";
import { useStore, useSupervision } from "../../store.js";
import { Button } from "../primitives.js";
import { StateDot } from "../pickers/marks.js";

import { Section } from "./section.js";
import type { Work } from "./use-work.js";

const STATE_LABEL = {
  not_started: "暂无运行记录",
  setup: "正在准备工作区",
  running: "运行中",
  quiet: "运行中，暂时没有新活动",
  waiting_human: "等待你处理",
  failed: "执行失败",
  stopped: "执行已停止",
  cancelled: "执行已取消",
  done: "执行已结束",
  review: "等待检查或审查",
  stale: "方向或输入已变化",
} as const;

const EVIDENCE_LABEL = {
  work: "工作",
  dependency: "前置工作",
  run: "运行",
  workspace: "工作区",
  review: "变更与检查",
  check: "检查",
  request: "需要你处理",
  conversation: "讨论输入",
  result: "结果",
  conclusion: "候选结论",
  content: "资料版本",
} as const;

interface DirectionRow {
  kind: "work" | "dependency" | "checks" | "material" | "scope" | "candidate";
  id: string;
  before: string;
  after: string;
}

const DIRECTION_LABEL: Record<DirectionRow["kind"], string> = {
  work: "工作输入",
  dependency: "前置输入",
  checks: "检查配置",
  material: "资料",
  scope: "作用域",
  candidate: "候选目标",
};

function changedComponents(
  kind: DirectionRow["kind"],
  current: readonly ExecutionInputComponentRevision[],
  recorded: readonly ExecutionInputComponentRevision[],
): DirectionRow[] {
  const before = new Map(recorded.map((item) => [item.id, item.revision]));
  const rows: DirectionRow[] = [];
  for (const item of current) {
    const prior = before.get(item.id);
    if (prior !== item.revision)
      rows.push({ kind, id: item.id, before: prior ?? "∅", after: item.revision });
    before.delete(item.id);
  }
  for (const [id, revision] of before) rows.push({ kind, id, before: revision, after: "∅" });
  return rows;
}

function directionRows(snapshot: SupervisionSnapshot): DirectionRow[] {
  const input = snapshot.executionInput;
  const rows = [
    ...changedComponents("dependency", input.dependencies, input.recordedDependencies),
    ...changedComponents("material", input.materials, input.recordedMaterials),
    ...changedComponents("scope", input.scopes, input.recordedScopes),
  ];
  if (input.recordedWorkRevision && input.workRevision !== input.recordedWorkRevision)
    rows.unshift({
      kind: "work",
      id: snapshot.workId,
      before: input.recordedWorkRevision,
      after: input.workRevision ?? "∅",
    });
  if (input.recordedChecksRevision && input.checksRevision !== input.recordedChecksRevision)
    rows.push({
      kind: "checks",
      id: snapshot.workId,
      before: input.recordedChecksRevision,
      after: input.checksRevision ?? "∅",
    });
  if (snapshot.candidateTarget?.stale)
    rows.push({
      kind: "candidate",
      id: snapshot.candidateTarget.targetBranch,
      before: snapshot.candidateTarget.recordedCommit ?? "∅",
      after: snapshot.candidateTarget.currentCommit ?? "∅",
    });
  return rows;
}

function importantEvidence(snapshot: SupervisionSnapshot) {
  const kinds = new Set(["run", "result", "conclusion", "content", "review"]);
  return snapshot.evidence
    .filter((item) => kinds.has(item.kind))
    .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))
    .slice(0, 5);
}

export function WorkSupervision({ work }: { work: Work }) {
  const { lang } = useLang();
  const store = useStore();
  const supervision = useSupervision(work.id);
  const snapshot = supervision.readback?.snapshot;
  if (!supervision.supported || !snapshot) return null;
  const directions = directionRows(snapshot);
  const failedChecks = snapshot.checks.filter((check) => check.status === "failed");
  const unsatisfiedWorkChecks = snapshot.workChecks.filter((check) => check.status !== "passed");
  const artifacts = importantEvidence(snapshot).filter(
    (item) => item.kind !== "review" || failedChecks.length === 0,
  );
  const tone =
    snapshot.state === "failed" || snapshot.state === "stale"
      ? "red"
      : snapshot.state === "running" || snapshot.state === "setup"
        ? "blue"
        : "grey";
  const openWork = (id: string) => {
    if (store.helpers.taskById(id)) store.open({ kind: "task", id, tab: "detail" });
    else if (store.helpers.nodeById(id)) store.open({ kind: "node", id });
  };
  const action = (item: SupervisionEvidence): { label: string; run(): void } | null => {
    const link = item.link;
    if (link.kind === "inbox") return { label: msg("前往待处理"), run: () => store.go("chat") };
    if (link.kind === "run")
      return {
        label: msg("查看运行"),
        run: () =>
          store.open({
            kind: "task",
            id: link.workId,
            tab: "chat",
            pane: "chat",
            runId: link.id,
          }),
      };
    if (link.kind === "review")
      return {
        label: msg("查看变更和检查"),
        run: () =>
          store.open({
            kind: "task",
            id: link.workId,
            tab: "detail",
            pane: "diff",
            runId: link.id,
          }),
      };
    if (link.kind === "work") return { label: msg("打开工作"), run: () => openWork(link.id) };
    if (link.kind === "workspace")
      return { label: msg("查看工作区"), run: () => store.go("settings") };
    if (link.kind === "result" && link.path)
      return {
        label: msg("打开产物"),
        run: () => store.openFile(link.path!, { newTab: true }),
      };
    if (link.kind === "content" && link.path)
      return {
        label: msg("打开资料"),
        run: () => store.openFile(link.path!, { newTab: true }),
      };
    return null;
  };
  const renderEvidence = (item: SupervisionEvidence) => {
    const target = action(item);
    const status =
      item.status === "adopted"
        ? msg("已采用")
        : item.status === "candidate"
          ? msg("候选，尚未采用")
          : null;
    return (
      <li key={item.id} className="flex min-w-0 items-center gap-2 py-1">
        <span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">
          {msg(EVIDENCE_LABEL[item.kind])}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-text-1">{item.title}</span>
        {status && (
          <span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">{status}</span>
        )}
        {target ? (
          <Button variant="link" size="xs" onClick={target.run}>
            {target.label} <IconArrowRight size={12} />
          </Button>
        ) : (
          <span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">
            {msg("当前没有可直接打开的页面")}
          </span>
        )}
      </li>
    );
  };
  return (
    <Section title={msg("监督")}>
      <div className="flex min-w-0 items-center gap-2">
        <StateDot tone={tone} pulse={snapshot.state === "running" || snapshot.state === "setup"} />
        <span className="min-w-0 flex-1 truncate text-[13px] text-text-1">
          {msg(STATE_LABEL[snapshot.state])}
        </span>
        <time
          dateTime={snapshot.observedAt}
          className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3"
        >
          {msg(
            "最后确认 {0}",
            new Date(snapshot.observedAt).toLocaleString(lang === "zh" ? "zh-CN" : "en"),
          )}
        </time>
      </div>
      {(snapshot.progressPercent !== null || snapshot.recordedCostUsd !== null) && (
        <p className="mt-1 text-[11.5px] text-text-3">
          {snapshot.progressPercent !== null && msg("进度 {0}%", snapshot.progressPercent)}
          {snapshot.progressPercent !== null && snapshot.recordedCostUsd !== null ? " · " : ""}
          {snapshot.recordedCostUsd !== null &&
            msg("已记录费用 ${0}", snapshot.recordedCostUsd.toFixed(4))}
        </p>
      )}
      {!snapshot.latestRun && (
        <p className="mt-1 min-w-0 truncate text-[11.5px] text-text-3">
          {msg("工作记录状态：{0}", work.state.label ?? msg("未明确"))}
        </p>
      )}
      {snapshot.executionInput.status === "stale" && (
        <p className="mt-2 text-[12.5px] leading-5 text-red">
          {msg("执行依据已过期；请回到该工作重新执行，再检查候选结果。")}
        </p>
      )}
      {(snapshot.executionInput.status === "unavailable" ||
        snapshot.executionInput.status === "unrecorded") &&
        snapshot.latestRun && (
          <p className="mt-2 text-[12.5px] leading-5 text-text-3">
            {snapshot.executionInput.status === "unavailable"
              ? msg("执行依据当前无法读回，不能据此判断输入是否变化。")
              : msg("这次执行没有输入回执，不能把未知当作未变化。")}
          </p>
        )}
      {unsatisfiedWorkChecks.length > 0 && (
        <ul className="mt-2 rounded-md bg-block px-2 py-1">
          {unsatisfiedWorkChecks.map((check) => (
            <li key={check.id} className="flex min-w-0 items-center gap-2">
              <span
                className={`min-w-0 flex-1 truncate text-[12.5px] ${check.status === "failed" ? "text-red" : "text-amber"}`}
              >
                {check.status === "failed"
                  ? msg("正式验收未通过：{0}", check.command)
                  : msg("正式验收待确认：{0}", check.command)}
              </span>
              <Button
                variant="link"
                size="xs"
                onClick={() => store.open({ kind: "task", id: work.id, tab: "detail" })}
              >
                {msg("打开工作结果")} <IconArrowRight size={12} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {failedChecks.length > 0 && (
        <ul className="mt-2 rounded-md bg-red-soft px-2 py-1">
          {failedChecks.map((check) => (
            <li key={check.id} className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-red">
                {msg("检查未通过：{0}", check.command)}
              </span>
              <Button
                variant="link"
                size="xs"
                onClick={() =>
                  store.open({
                    kind: "task",
                    id: work.id,
                    tab: "detail",
                    pane: "diff",
                    ...(check.runId ? { runId: check.runId } : {}),
                  })
                }
              >
                {msg("查看变更和检查")} <IconArrowRight size={12} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {snapshot.requests.length > 0 && (
        <ul className="mt-2">
          {snapshot.evidence.filter((item) => item.kind === "request").map(renderEvidence)}
        </ul>
      )}
      {artifacts.length > 0 && (
        <div className="mt-3">
          <p className="truncate text-[11.5px] text-text-3">{msg("最近可核对结果")}</p>
          <ul>{artifacts.map(renderEvidence)}</ul>
        </div>
      )}
      {directions.length > 0 && (
        <details className="mt-3 text-[11.5px] text-text-3">
          <summary className="cursor-pointer truncate">
            {msg("受影响输入 {0} 项", directions.length)}
          </summary>
          <ul className="mt-1 space-y-1">
            {directions.map((row) => (
              <li key={`${row.kind}:${row.id}`} className="min-w-0 truncate">
                {msg(
                  "{0}：{1}（{2} → {3}）",
                  msg(DIRECTION_LABEL[row.kind]),
                  row.id,
                  row.before.slice(0, 12),
                  row.after.slice(0, 12),
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {snapshot.handoff.branch && (
        <div className="mt-3 rounded-md bg-block px-2 py-1.5 text-[11.5px] text-text-3">
          <p className="min-w-0 truncate">
            {msg(
              "可从分支 {0} 继续，已保留 {1} 项结果，仍有 {2} 项未满足。",
              snapshot.handoff.branch,
              snapshot.handoff.completedEvidenceIds.length,
              snapshot.handoff.remainingEvidenceIds.length,
            )}
          </p>
        </div>
      )}
      <details className="mt-2 text-[11px] text-text-4">
        <summary className="cursor-pointer truncate">{msg("技术依据")}</summary>
        <p className="min-w-0 truncate">{msg("快照修订：{0}", snapshot.digest)}</p>
        {snapshot.handoff.candidateCommit && (
          <p className="min-w-0 truncate">
            {msg("候选提交：{0}", snapshot.handoff.candidateCommit)}
          </p>
        )}
      </details>
    </Section>
  );
}
