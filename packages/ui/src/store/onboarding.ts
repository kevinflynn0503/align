// Derived from Multica 00e24a8eded8d79809d877325dcaaa2e4a3aebb7.
// Sources: packages/core/onboarding/step-order.ts, packages/core/onboarding/types.ts,
// packages/core/onboarding/store.ts,
// packages/core/onboarding/use-bootstrap-mika.ts. Attribution: third_party/multica.
// Align uses its project-scoped Host/CAS receipts; no cloud/auth/analytics or Mika identity.

import type {
  HistorySource,
  InheritSource,
  LegacyOnboardingDraft,
  OnboardingDraft,
  OnboardingBootstrapIntent,
  OnboardingStep,
  OnboardingView,
  SaveOnboardingInput,
  TreeProposal,
  TurnOptions,
} from "@align/contracts";
import {
  HISTORY_SOURCES,
  INHERIT_SOURCES,
  ONBOARDING_STEP_ORDER,
  onboardingBootstrapIntent,
  providerForRuntime,
  runtimeIdOf,
} from "@align/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Runtime, CoordinatorEvent, Event } from "../data/model.js";
import { useHost } from "../host/context.js";
import {
  onboardingQueryKey,
  useOnboardingQuery,
  useRunStreams,
  useInbox,
  useAreas,
  useRuns,
} from "../host/queries.js";
import { askOf } from "../host/transcript.js";
import { coordinatorEvents } from "../host/vm-coordinator.js";
import { rel } from "../host/vm.js";
import { scopedKey } from "../host/queries.js";
import { cliIdentity } from "../lib/cli-identity.js";
import { msg } from "../lib/i18n.js";
import { useStore } from "./context.js";

export { ONBOARDING_STEP_ORDER };
export type OnboardingPlan = Extract<CoordinatorEvent, { kind: "plan" }> & {
  readonly runId: string;
};
export const LEGACY_ONBOARDING_KEY = "align.onboarding.receipt";
const stale = () => new Error("ONBOARDING_PROJECT_CHANGED");
export function onboardingError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/CONFLICT|READBACK/.test(text)) return msg("保存结果未能确认，请重新加载后重试。");
  if (text.includes("ONBOARDING_PROBE_TIMEOUT")) return msg("探测超过等待时间，请重试或先继续。");
  if (/ONBOARDING_(?:RUNTIME_NOT_READY|COORDINATOR_REQUIRED)/.test(text))
    return msg("请先连接一个可用的 Agent。");
  if (text.includes("ONBOARDING_RETRY_REQUIRED"))
    return msg("内容已改变，请用重试发起新的一次运行。");
  return text.includes("ONBOARDING_") ? msg("引导操作未能确认，请重试。") : text;
}
const errorText = onboardingError;

const projectFlushes = new WeakMap<object, Map<string, Set<() => Promise<unknown>>>>();
/** The project-switch actions await public controller commits, never private state. */
export async function flushOnboardingDrafts(
  host: object,
  root: string | null | undefined,
): Promise<void> {
  if (!root) return;
  for (const commit of projectFlushes.get(host)?.get(root) ?? []) await commit();
}

/** Invalid/mismatched bytes stay untouched. The Host remains the import authority. */
export function parseLegacyOnboarding(
  raw: string | null,
  root: string,
): LegacyOnboardingDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (
      !value ||
      Array.isArray(value) ||
      Object.keys(value).some(
        (key) =>
          !["repoRoot", "intro", "goal", "focus", "template", "skipped", "briefText"].includes(key),
      ) ||
      value.repoRoot !== root ||
      typeof value.intro !== "boolean" ||
      typeof value.skipped !== "boolean" ||
      typeof value.briefText !== "string" ||
      ![value.goal, value.focus, value.template].every(
        (field) => field === null || typeof field === "string",
      )
    )
      return null;
    const { intro, goal, focus, template, skipped, briefText } = value;
    return { intro, goal, focus, template, skipped, briefText } as LegacyOnboardingDraft;
  } catch {
    return null;
  }
}

/** The only localStorage operation is a confirmed, byte-preserving legacy migration. */
export async function importLegacyOnboarding(
  root: string,
  host: Pick<ReturnType<typeof useHost>, "importOnboarding" | "readOnboarding">,
  view: OnboardingView,
  storage: Pick<Storage, "getItem" | "removeItem"> | null,
): Promise<OnboardingView> {
  if (view.state || !storage) return view;
  let raw: string | null;
  try {
    raw = storage.getItem(LEGACY_ONBOARDING_KEY);
  } catch {
    return view;
  }
  const legacy = parseLegacyOnboarding(raw, root);
  if (!legacy) return view;
  const receipt = await host.importOnboarding({ sourceRepoRoot: root, legacy }, root);
  const readback = await host.readOnboarding(root);
  if (readback.revision !== receipt.view.revision || readback.state?.repoRoot !== root)
    throw new Error("ONBOARDING_IMPORT_READBACK_CONFLICT");
  if (receipt.imported) {
    const actual = readback.state!.draft;
    if (
      ["intro", "goal", "focus", "template", "briefText"].some(
        (key) =>
          actual[key as keyof OnboardingDraft] !== legacy[key as keyof LegacyOnboardingDraft],
      ) ||
      actual.runtimeSkipped !== legacy.skipped
    )
      throw new Error("ONBOARDING_IMPORT_READBACK_CONFLICT");
    try {
      if (storage.getItem(LEGACY_ONBOARDING_KEY) === raw) storage.removeItem(LEGACY_ONBOARDING_KEY);
    } catch {
      /* Host copy is confirmed; restricted storage stays intact. */
    }
  }
  return readback;
}

type ScanState = {
  epoch: number;
  probing: boolean;
  timedOut: boolean;
  error: string | null;
  targets?: readonly string[];
  verified?: readonly string[];
};
type BootstrapPhase =
  "idle" | "starting" | "running" | "waiting" | "completed" | "failed" | "stopped";
const timeout = <T>(pending: Promise<T>, ms: number): Promise<T> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("ONBOARDING_PROBE_TIMEOUT")), ms);
    pending.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });

export type WorkspaceSource = "docs" | "git" | HistorySource;

const HISTORY_NAMES: Readonly<Record<string, string>> = { gemini: "Gemini CLI" };
/** The CLI's product name as the materials list shows it. */
export function historyToolName(tool: string): string {
  const identity = cliIdentity(tool);
  return identity.family ? identity.name : (HISTORY_NAMES[tool] ?? tool);
}
const isHistorySource = (id: string): id is HistorySource =>
  (HISTORY_SOURCES as readonly string[]).includes(id);

/** What the Host collects for the sources a person ticked; code is always read, so TODO markers always are. */
export function inheritSources(sources: readonly string[] = []): InheritSource[] {
  const picked = sources.filter((id): id is InheritSource =>
    (INHERIT_SOURCES as readonly string[]).includes(id),
  );
  return [...new Set<InheritSource>(["todo", ...picked])];
}

/**
 * What the coordinator is asked to do, built from the sources a person ticked. The Host
 * collects the history itself, read-only, and hands the coordinator a digest of it; this
 * text only says what was asked for. Code is always read.
 */
export function workspaceBrief(sources: readonly string[] = []): string {
  const has = (id: WorkspaceSource) => sources.includes(id);
  const read = [msg("代码").toLowerCase()];
  if (has("docs")) read.push(msg("文档").toLowerCase());
  if (has("git")) read.push(msg("提交记录"));
  const parts = [
    msg("读这个仓库的{0}，为它搭建工作空间：", read.join("、")) +
      msg(
        "按模块划分频道，写清每个频道负责的路径和一句说明，登记已有的重要文档，再提出几项可以独立完成、带验收标准的工作。只提议，不修改文件。",
      ),
  ];
  const history = sources.filter(isHistorySource).map(historyToolName);
  if (history.length)
    parts.push(
      msg(
        "本机上与这个仓库有关的 {0} 对话已经整理成摘要，附在后面：用它判断哪些事做完了、哪些没做完，只当线索。",
        history.join("、"),
      ),
    );
  return parts.join("\n\n");
}

/**
 * The part of a proposal a person kept: chosen areas plus the ancestors they hang from,
 * and chosen tasks whose area survives. Omitted lists keep everything of that kind.
 */
export function reduceProposal(
  proposal: TreeProposal,
  keep?: { areaIds?: readonly string[]; taskIds?: readonly string[] },
): TreeProposal {
  if (!keep || (!keep.areaIds && !keep.taskIds)) return proposal;
  const byId = new Map(proposal.areas.map((area) => [area.id, area]));
  const kept = new Set<string>();
  const add = (id: string | null) => {
    for (let at = id; at && byId.has(at) && !kept.has(at); at = byId.get(at)!.parentId)
      kept.add(at);
  };
  for (const area of proposal.areas)
    if (!keep.areaIds || keep.areaIds.includes(area.id)) add(area.id);
  const taskIds = keep.taskIds ? new Set(keep.taskIds) : null;
  return {
    areas: proposal.areas.filter((area) => kept.has(area.id)),
    // An area the proposal does not define already exists in the project and stays valid.
    tasks: proposal.tasks.filter(
      (task) =>
        (!taskIds || taskIds.has(task.id)) && (kept.has(task.areaId) || !byId.has(task.areaId)),
    ),
  };
}

/** The Runs onboarding itself started (its planning turns), so a conversation view can leave them to the guide's own steps. */
export function useOnboardingRunIds(): ReadonlySet<string> {
  const store = useStore();
  const query = useOnboardingQuery(store.project?.repoRoot ?? null);
  const requests = query.data?.state?.requests;
  return useMemo(
    () =>
      new Set(
        (requests ?? []).map((request) => request.runId).filter((id): id is string => Boolean(id)),
      ),
    [requests],
  );
}

/** One instance in the Onboarding screen; children receive its public flow as props. */
export function useOnboardingFlow(primaryRuntimes: readonly Runtime[] = []) {
  const host = useHost(),
    store = useStore(),
    client = useQueryClient();
  const root = store.project?.repoRoot ?? null;
  const query = useOnboardingQuery(root);
  // An existing codebase is set up from what is in it; an empty one starts from a request.
  const repoQuery = useQuery({
    queryKey: ["onboarding-repo-kind", root],
    enabled: Boolean(root),
    staleTime: Infinity,
    queryFn: async () => (await host.repoKind?.()) ?? "new",
  });
  // The local CLIs that kept conversations in this repository: each is a material that may be read.
  const conversationsQuery = useQuery({
    queryKey: ["onboarding-repo-conversations", root],
    enabled: Boolean(root),
    staleTime: 30_000,
    queryFn: async () => (await host.repoConversations?.()) ?? [],
  });
  const scope = useRef({ root, token: 0 });
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const base = useRef<OnboardingView | undefined>(undefined);
  const dirty = useRef<Partial<OnboardingDraft>>({});
  const edits = useRef(0),
    busy = useRef(0);
  const draftRef = useRef<OnboardingDraft | null>(null);
  const pendingFlush = useRef<Promise<OnboardingView> | null>(null);
  const pendingBootstrap = useRef<{
    requestId: string;
    agentId: string;
    brief: string;
    intent: OnboardingBootstrapIntent;
  } | null>(null);
  const pendingStart = useRef<{
    origin: typeof scope.current;
    signature: string;
    job: Promise<OnboardingView>;
  } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [local, setLocal] = useState<{
    root: string | null;
    draft: OnboardingDraft | null;
    error: string | null;
    busy: number;
  }>({ root, draft: null, error: null, busy: 0 });
  const scanEpoch = useRef(0),
    softTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [scan, setScan] = useState<ScanState>({
    epoch: 0,
    probing: false,
    timedOut: false,
    error: null,
  });
  /** The node whose work tree shows what the accepted proposal created (`showAcceptedWork`). */
  const acceptedNodeRef = useRef<string | null>(null);
  const runtimeRef = useRef(primaryRuntimes);
  const probeValidity = useRef(new Map<string, boolean>());
  runtimeRef.current = primaryRuntimes;
  if (scope.current.root !== root) {
    scope.current = { root, token: scope.current.token + 1 };
    base.current = undefined;
    dirty.current = {};
    draftRef.current = null;
    edits.current = 0;
    busy.current = 0;
    queue.current = Promise.resolve();
    pendingFlush.current = null;
    pendingBootstrap.current = null;
    pendingStart.current = null;
    scanEpoch.current++;
    clearTimeout(saveTimer.current);
    clearTimeout(softTimer.current);
  }
  const current = useCallback((captured: typeof scope.current) => scope.current === captured, []);
  const publish = useCallback(
    (patch: Partial<typeof local>) =>
      setLocal((value) => ({
        ...(value.root === scope.current.root ? value : { draft: null, error: null, busy: 0 }),
        root: scope.current.root,
        ...patch,
      })),
    [],
  );
  const apply = useCallback(
    (view: OnboardingView, captured: typeof scope.current) => {
      if (!current(captured)) throw stale();
      if (view.state && view.state.repoRoot !== captured.root) throw stale();
      base.current = view;
      draftRef.current = view.state ? { ...view.state.draft, ...dirty.current } : null;
      publish({ draft: draftRef.current, error: null });
      client.setQueryData(onboardingQueryKey(captured.root), view);
      return view;
    },
    [client, current, publish],
  );
  const enqueue = useCallback(
    <T>(job: (captured: typeof scope.current) => Promise<T>): Promise<T> => {
      const captured = scope.current;
      if (!captured.root) return Promise.reject(stale());
      busy.current++;
      publish({ busy: busy.current, error: null });
      const next = queue.current
        .catch(() => undefined)
        .then(async () => {
          if (!current(captured)) throw stale();
          return job(captured);
        })
        .catch((error) => {
          if (current(captured)) publish({ error: errorText(error) });
          throw error;
        })
        .finally(() => {
          if (current(captured)) {
            busy.current--;
            publish({ busy: busy.current });
          }
        });
      queue.current = next;
      return next;
    },
    [current, publish],
  );
  const confirm = useCallback(
    async (receipt: OnboardingView, captured: typeof scope.current) => {
      const readback = await host.readOnboarding(captured.root!);
      if (readback.revision !== receipt.revision) throw new Error("ONBOARDING_READBACK_CONFLICT");
      return apply(readback, captured);
    },
    [apply, host],
  );
  const flushDraft = useCallback((): Promise<OnboardingView> => {
    clearTimeout(saveTimer.current);
    if (pendingFlush.current) return pendingFlush.current;
    const job = enqueue(async (captured) => {
      if (!base.current?.state) throw new Error("ONBOARDING_NOT_LOADED");
      while (Object.keys(dirty.current).length) {
        const generation = edits.current,
          patch = { ...dirty.current };
        const receipt = await host.saveOnboarding(
          { expectedRevision: base.current.revision, draft: patch },
          captured.root!,
        );
        const readback = await host.readOnboarding(captured.root!);
        if (!current(captured)) throw stale();
        if (readback.revision !== receipt.revision) throw new Error("ONBOARDING_READBACK_CONFLICT");
        if (generation === edits.current) dirty.current = {};
        apply(readback, captured);
      }
      return base.current!;
    });
    pendingFlush.current = job;
    void job
      .finally(() => {
        if (pendingFlush.current === job) pendingFlush.current = null;
      })
      .catch(() => undefined);
    return job;
  }, [apply, current, enqueue, host]);
  const updateDraft = useCallback(
    (patch: Partial<OnboardingDraft>) => {
      if (!draftRef.current) return;
      edits.current++;
      dirty.current = { ...dirty.current, ...patch };
      draftRef.current = { ...draftRef.current, ...patch };
      publish({ draft: draftRef.current, error: null });
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        void flushDraft().catch(() => undefined);
      }, 350);
    },
    [flushDraft, publish],
  );
  const save = useCallback(
    async (input: Omit<SaveOnboardingInput, "expectedRevision">) => {
      const origin = scope.current;
      await flushDraft();
      if (!current(origin)) throw stale();
      return enqueue(async (captured) =>
        confirm(
          await host.saveOnboarding(
            { ...input, expectedRevision: base.current!.revision },
            captured.root!,
          ),
          captured,
        ),
      );
    },
    [confirm, current, enqueue, flushDraft, host],
  );
  const reload = useCallback(
    () =>
      enqueue(async (captured) => {
        let view = await host.readOnboarding(captured.root!);
        if (!current(captured)) throw stale();
        let storage: Storage | null = null;
        try {
          storage = window.localStorage;
        } catch {
          /* No local legacy storage. */
        }
        view = await importLegacyOnboarding(captured.root!, host, view, storage);
        if (!current(captured)) throw stale();
        if (!view.state)
          view = await confirm(
            await host.saveOnboarding(
              { expectedRevision: view.revision, draft: { step: "welcome" } },
              captured.root!,
            ),
            captured,
          );
        dirty.current = {};
        edits.current++;
        return apply(view, captured);
      }),
    [apply, confirm, current, enqueue, host],
  );
  useEffect(() => {
    if (!root) return;
    let roots = projectFlushes.get(host);
    if (!roots) {
      roots = new Map();
      projectFlushes.set(host, roots);
    }
    const commits = roots.get(root) ?? new Set<() => Promise<unknown>>();
    roots.set(root, commits);
    const commit = () =>
      scope.current.root !== root
        ? Promise.reject(stale())
        : Object.keys(dirty.current).length
          ? flushDraft()
          : Promise.resolve();
    commits.add(commit);
    return () => {
      commits.delete(commit);
      if (!commits.size) roots.delete(root);
    };
  }, [flushDraft, host, root]);
  useEffect(() => {
    setScan({ epoch: scanEpoch.current, probing: false, timedOut: false, error: null });
  }, [root]);
  const initialized = useRef<string | null>(null);
  useEffect(() => {
    if (!root || !query.data || initialized.current === root) return;
    initialized.current = root;
    void reload().catch(() => undefined);
  }, [query.data, reload, root]);
  useEffect(() => {
    if (!query.data?.state || busy.current || query.data.state.repoRoot !== root) return;
    if (base.current?.state && query.data.state.revision < base.current.state.revision) return;
    if (Object.keys(dirty.current).length && query.data.revision !== base.current?.revision) {
      publish({ error: "ONBOARDING_CONFLICT" });
      return;
    }
    apply(query.data, scope.current);
  }, [apply, local.busy, publish, query.data, root]);
  useEffect(
    () => () => {
      scope.current = { root: scope.current.root, token: scope.current.token + 1 };
      initialized.current = null;
      busy.current = 0;
      clearTimeout(saveTimer.current);
      clearTimeout(softTimer.current);
      scanEpoch.current++;
    },
    [],
  );

  const rescan = useCallback(
    (onlyIds?: readonly string[]) => {
      const captured = scope.current,
        epoch = ++scanEpoch.current;
      const ids = runtimeRef.current
        .filter(
          (runtime) => runtime.kind !== "oneshot" && (!onlyIds || onlyIds.includes(runtime.id)),
        )
        .map((runtime) => runtime.id);
      let pending = ids.length;
      const work = [...ids];
      ids.forEach((id) => probeValidity.current.set(id, false));
      clearTimeout(softTimer.current);
      setScan({
        epoch,
        probing: pending > 0,
        timedOut: false,
        error: null,
        targets: ids,
        verified: [],
      });
      softTimer.current = setTimeout(() => {
        if (current(captured) && epoch === scanEpoch.current)
          setScan((value) => ({ ...value, timedOut: true }));
      }, 5000);
      const next = async (): Promise<void> => {
        const id = work.shift();
        if (!id || !current(captured) || epoch !== scanEpoch.current) return;
        try {
          const started = Date.now();
          const receipt = await timeout(host.probeRuntimes([id]), 20_000);
          const readback = await timeout(
            host.runtimes(),
            Math.max(1, 20_000 - (Date.now() - started)),
          );
          if (!current(captured) || epoch !== scanEpoch.current) return;
          if (
            !receipt.some((runtime) => runtime.id === id) ||
            !readback.some((runtime) => runtime.id === id)
          )
            throw new Error("ONBOARDING_PROBE_READBACK_FAILED");
          client.setQueryData(["runtimes"], readback);
          probeValidity.current.set(id, true);
          setScan((value) => ({ ...value, verified: [...(value.verified ?? []), id] }));
        } catch (error) {
          if (current(captured) && epoch === scanEpoch.current)
            setScan((value) => ({ ...value, error: errorText(error) }));
        } finally {
          if (current(captured) && epoch === scanEpoch.current) {
            pending--;
            if (!pending) {
              clearTimeout(softTimer.current);
              setScan((value) => ({ ...value, probing: false }));
            } else void next();
          }
        }
      };
      if (pending) {
        void next();
        void next();
      } else clearTimeout(softTimer.current);
    },
    [client, current, host],
  );
  const primaryKey = primaryRuntimes.map((runtime) => runtime.id).join("\0");
  const scanned = useRef<string | null>(null);
  useEffect(() => {
    const key = `${root}\0${primaryKey}`;
    if (!base.current?.state || !primaryKey || scanned.current === key) return;
    scanned.current = key;
    if (
      runtimeRef.current.some(
        (runtime) =>
          runtime.kind !== "oneshot" &&
          (runtime.status === "unprobed" || probeValidity.current.get(runtime.id) === false),
      )
    )
      rescan();
  }, [local.draft, primaryKey, rescan, root]);

  const view = local.root === root ? base.current : undefined;
  const draft = local.root === root ? local.draft : null;
  const receipt = view?.state ?? null;
  const request = receipt?.requests.at(-1);
  const runId = request?.runId;
  const streams = useRunStreams(runId ? [runId] : []);
  const rawEvents = runId ? (streams[runId] ?? []) : [];
  // Only this receipt's exact Run can ask inside this project's onboarding.

  const runs = useRuns(),
    inbox = useInbox(),
    areas = useAreas();
  const liveRun = runs.find((run) => run.id === runId);
  const pending: Extract<Event, { kind: "ask" }>[] =
    receipt?.repoRoot === root && request
      ? inbox.flatMap((item) =>
          item.runId === request.runId &&
          (!item.agentId || item.agentId === request.agentId) &&
          item.kind === "question"
            ? [{ kind: "ask" as const, ...askOf(item) }]
            : [],
        )
      : [];

  const exactProposal = inbox.find((item) => item.kind === "proposal" && item.runId === runId);
  const proposalRef = useRef(exactProposal);
  proposalRef.current = exactProposal;
  const refreshReceipt = useCallback(
    () =>
      enqueue(async (captured) => confirm(await host.refreshOnboarding(captured.root!), captured)),
    [confirm, enqueue, host],
  );
  const lastEvent = rawEvents.at(-1);
  const refreshStamp = useRef("");
  useEffect(() => {
    const terminal = liveRun && !["running", "waiting_human"].includes(liveRun.outcome);
    const stamp = `${root}:${runId}:${terminal ? liveRun.outcome : ""}:${exactProposal?.id ?? ""}`;
    if (!runId || (!terminal && !exactProposal) || stamp === refreshStamp.current) return;
    refreshStamp.current = stamp;
    // A failed refresh must not leave the receipt stale for good: the next change tries again.
    void refreshReceipt().catch(() => {
      if (refreshStamp.current === stamp) refreshStamp.current = "";
    });
  }, [exactProposal, lastEvent, liveRun, refreshReceipt, root, runId]);
  let phase: BootstrapPhase = "idle";
  // The receipt is a snapshot; until it records an end, the Run itself says where it is.
  const recorded = request?.execution?.outcome;
  const outcome =
    recorded && !["running", "waiting_human"].includes(recorded)
      ? recorded
      : (liveRun?.outcome ?? recorded);
  if (request)
    phase =
      request.phase === "launch_failed"
        ? "failed"
        : outcome === "done"
          ? "completed"
          : outcome === "failed" || outcome === "interrupted"
            ? "failed"
            : outcome === "stopped"
              ? "stopped"
              : outcome === "waiting_human"
                ? "waiting"
                : request.phase === "allocated"
                  ? "starting"
                  : "running";
  const isLive = phase === "starting" || phase === "running" || phase === "waiting";
  const events: CoordinatorEvent[] = runId
    ? coordinatorEvents(rawEvents, {
        runId,
        live: isLive,
        // A proposal is an answer too: don't call it "no content".
        answered: exactProposal?.kind === "proposal",
        progress: "coordinator",
      })
    : [];
  let plan: OnboardingPlan | undefined;
  if (exactProposal?.kind === "proposal" && runId) {
    const known = new Map(areas.map((area) => [area.id, area.title]));
    const titles = new Map([
      ...known,
      ...exactProposal.proposal.areas.map((area) => [area.id, area.title] as const),
    ]);
    plan = {
      kind: "plan",
      key: `plan:${exactProposal.id}`,
      id: exactProposal.id,
      at: rel(exactProposal.createdAt),
      runId,
      goal: exactProposal.title,
      items: exactProposal.proposal.tasks.map((task) => ({
        id: task.id,
        title: task.title,
        node: task.areaId,
        nodeTitle: titles.get(task.areaId) ?? task.areaId,
        assignee: null,
        acceptance: task.acceptance,
      })),
      nodes: exactProposal.proposal.areas.map((area) => ({
        id: area.id,
        title: area.title,
        parent: area.parentId,
        owner: area.owner,
      })),
      newNodes: exactProposal.proposal.areas
        .filter((area) => !known.has(area.id))
        .map((area) => area.title),
    };
  }
  const advance = async (step: OnboardingStep, patch: Partial<OnboardingDraft> = {}) =>
    save({ draft: { ...patch, step } });
  const startFirstRun = (
    text?: string,
    retry = false,
    scopeOverride?: OnboardingBootstrapIntent,
    turnOptions?: TurnOptions,
  ): Promise<OnboardingView> => {
    const origin = scope.current;
    const previousIntent = base.current?.state?.requests.at(-1)?.intent;
    const intent = {
      intent:
        scopeOverride ??
        (previousIntent !== undefined || (!retry && base.current?.state?.requests.at(-1))
          ? onboardingBootstrapIntent(previousIntent)
          : ("project_plan" as const)),
      agentId: draftRef.current?.coordinatorAgentId ?? "",
      brief: text ?? draftRef.current?.briefText ?? "",
      options: turnOptions ?? {},
    };
    const signature = JSON.stringify(intent);
    const active = pendingStart.current;
    if (active?.origin === origin)
      return active.signature === signature
        ? active.job
        : Promise.reject(new Error("ONBOARDING_RETRY_REQUIRED"));
    const job = (async () => {
      if (text !== undefined) updateDraft({ briefText: text });
      await flushDraft();
      if (!current(origin)) throw stale();
      return enqueue(async (captured) => {
        const state = base.current!.state!,
          previous = state.requests.at(-1);
        if (!intent.agentId) throw new Error("ONBOARDING_COORDINATOR_REQUIRED");
        const retryInput = pendingBootstrap.current;
        const selected = !retry && previous && !retryInput ? previous : null;
        if (
          selected &&
          (selected.brief !== intent.brief ||
            selected.agentId !== intent.agentId ||
            selected.intent !== intent.intent)
        )
          throw new Error("ONBOARDING_RETRY_REQUIRED");
        if (
          retryInput &&
          (retryInput.agentId !== intent.agentId ||
            retryInput.brief !== intent.brief ||
            retryInput.intent !== intent.intent)
        )
          throw new Error("ONBOARDING_RETRY_REQUIRED");
        const requestId = selected?.requestId ?? retryInput?.requestId ?? crypto.randomUUID();
        pendingBootstrap.current = {
          intent: intent.intent,
          requestId,
          agentId: intent.agentId,
          brief: intent.brief,
        };
        let result: OnboardingView;
        try {
          result = await host.bootstrapOnboarding(
            {
              expectedRevision: base.current!.revision,
              requestId,
              intent: selected?.intent ?? intent.intent,
              agentId: selected?.agentId ?? intent.agentId,
              brief: selected?.brief ?? intent.brief,
              options: selected ? selected.options : intent.options,
            },
            captured.root!,
          );
        } catch (error) {
          try {
            const actual = await host.readOnboarding(captured.root!);
            if (!actual.state?.requests.some((entry) => entry.requestId === requestId)) throw error;
            result = apply(actual, captured);
          } catch {
            throw error;
          }
        }
        const readback = await confirm(result, captured);
        const actual = readback.state?.requests.find((entry) => entry.requestId === requestId);
        if (
          !actual ||
          actual.runId !==
            result.state?.requests.find((entry) => entry.requestId === requestId)?.runId
        )
          throw new Error("ONBOARDING_BOOTSTRAP_READBACK_FAILED");
        pendingBootstrap.current = null;
        return readback;
      });
    })();
    pendingStart.current = { origin, signature, job };
    void job
      .finally(() => {
        if (pendingStart.current?.job === job) pendingStart.current = null;
      })
      .catch(() => undefined);
    return job;
  };
  const connect = async (
    runtimeId: string,
    name?: string,
    override?: { model?: string; effort?: string },
  ) => {
    const origin = scope.current;
    const runtime = runtimeRef.current.find((entry) => entry.id === runtimeId);
    if (!runtime || runtime.kind === "oneshot" || runtime.status !== "ready")
      throw new Error("ONBOARDING_RUNTIME_NOT_READY");
    const selection = draftRef.current;
    updateDraft({
      runtimeId,
      model:
        override?.model ??
        (selection?.runtimeId === runtimeId
          ? selection.model
          : (runtime.modelCatalog?.find((item) => item.default)?.id ?? "")),
      ...(name ? { agentName: name } : {}),
    });
    await flushDraft();
    if (!current(origin)) throw stale();
    return enqueue(async (captured) => {
      const selected = base.current!.state!.draft;
      const freshRuntime = (await host.runtimes()).find((entry) => entry.id === runtimeId);
      if (
        !freshRuntime ||
        freshRuntime.status !== "ready" ||
        freshRuntime.kind === "oneshot" ||
        probeValidity.current.get(runtimeId) === false
      )
        throw new Error("ONBOARDING_RUNTIME_NOT_READY");
      const project = await host.project();
      if (project?.repoRoot !== captured.root || !current(captured)) throw stale();
      const agents = await host.agents();
      if (!current(captured)) throw stale();
      const allocatedId = `onboarding-${runtime.key}`;
      const existing = agents.find(
        (agent) =>
          !agent.archived &&
          agent.role === "coordinator" &&
          (agent.id === selected.coordinatorAgentId ||
            agent.id === project.coordinatorId ||
            agent.id === allocatedId),
      );
      const id = existing?.id ?? allocatedId;
      if (!existing && agents.some((agent) => agent.id === id))
        throw new Error("ONBOARDING_AGENT_ID_CONFLICT");
      const sameRuntime = Boolean(existing && runtimeIdOf(existing) === runtimeId);
      const saved = await host.saveAgent(
        {
          id,
          name: selected.agentName || name || existing?.name || "Agent 1",
          ...(existing?.description !== undefined ? { description: existing.description } : {}),
          ...(existing?.avatar !== undefined ? { avatar: existing.avatar } : {}),
          ...(existing?.envRefs !== undefined ? { envRefs: existing.envRefs } : {}),
          role: "coordinator",
          provider: providerForRuntime(runtimeId),
          runtime: runtimeId,
          model: selected.model,
          isolation: existing?.isolation ?? "shared",
          instructions: existing?.instructions ?? "",
          effort: override?.effort ?? (sameRuntime ? (existing?.effort ?? "") : ""),
          ...(sameRuntime && existing?.serviceTier !== undefined
            ? { serviceTier: existing.serviceTier }
            : {}),
          ...(existing?.maxConcurrent !== undefined
            ? { maxConcurrent: existing.maxConcurrent }
            : {}),
          archived: false,
          skills: existing?.skills ?? [],
          ...(existing?.mcp ? { mcp: existing.mcp } : {}),
          disabledRuntimeSkills: sameRuntime ? (existing?.disabledRuntimeSkills ?? []) : [],
        },
        captured.root!,
      );
      const readback = await host.agents();
      if (!current(captured) || (await host.project())?.repoRoot !== captured.root) throw stale();
      if (
        !readback.some(
          (agent) => agent.id === saved.id && !agent.archived && agent.runtime === runtimeId,
        )
      )
        throw new Error("ONBOARDING_AGENT_READBACK_FAILED");
      client.setQueryData(scopedKey("agents", captured.root), readback);
      const bound = await confirm(
        await host.saveOnboarding(
          {
            expectedRevision: base.current!.revision,
            draft: { coordinatorAgentId: saved.id, runtimeSkipped: false, step: "brief" },
          },
          captured.root!,
        ),
        captured,
      );
      const projectReadback = await host.project();
      if (!current(captured) || projectReadback?.repoRoot !== captured.root) throw stale();
      if (projectReadback.coordinatorId !== saved.id)
        throw new Error("ONBOARDING_COORDINATOR_BINDING_NOT_CONFIRMED");
      await client.invalidateQueries({ queryKey: ["project"] });
      return bound;
    });
  };
  /** Point the workbench (the guide's live preview) at the work the person accepted. */
  const showAcceptedWork = () => {
    const work = base.current?.state?.firstAcceptedWork;
    const node =
      acceptedNodeRef.current ??
      work?.areas[0]?.id ??
      store.tasks.find((task) => task.id === work?.tasks[0]?.id)?.node ??
      null;
    if (node && store.nav !== `channel:${node}`) store.go(`channel:${node}`);
  };
  const acceptPlan = async (keep?: { areaIds?: string[]; taskIds?: string[] }) => {
    const origin = scope.current;
    await flushDraft();
    if (!current(origin)) throw stale();
    return enqueue(async (captured) => {
      const item = proposalRef.current;
      const selected = base.current!.state?.requests.at(-1);
      if (item?.kind !== "proposal" || item.runId !== selected?.runId)
        throw new Error("ONBOARDING_PROPOSAL_STALE");
      const proposal = reduceProposal(item.proposal, keep);
      if (!proposal.areas.length && !proposal.tasks.length)
        throw new Error("ONBOARDING_PROPOSAL_EMPTY");
      await host.acceptProposal(item.id, proposal);
      const refreshed = await confirm(await host.refreshOnboarding(captured.root!), captured);
      const accepted = refreshed.state?.firstAcceptedWork;
      if (!accepted) throw new Error("ONBOARDING_ACCEPTANCE_NOT_CONFIRMED");
      // The live preview moves to what was just created: the first new channel, or the node
      // the first task landed on (the project's own work tree when no channel was proposed).
      const firstTask = accepted.tasks[0]?.id;
      acceptedNodeRef.current =
        accepted.areas[0]?.id ??
        (firstTask ? (await host.tasks()).find((task) => task.id === firstTask)?.areaId : null) ??
        null;
      showAcceptedWork();
      return confirm(
        await host.saveOnboarding(
          { expectedRevision: refreshed.revision, draft: { step: "ready" } },
          captured.root!,
        ),
        captured,
      );
    });
  };
  const finishConfig = async (destination: "board" | "chat" = "board") => {
    const origin = scope.current;
    await save({
      flow: base.current?.state?.flow.skipped
        ? { dismissed: true }
        : { configurationCompleted: true, dismissed: true },
    });
    if (!current(origin)) throw stale();
    if (destination === "chat")
      store.setChatDraft(
        base.current?.state?.requests.length ? "" : (draftRef.current?.briefText ?? ""),
      );
    await store.finishOnboarding();
    if (!current(origin)) throw stale();
    if (destination === "chat") store.go("chat");
  };
  /**
   * The last step: leave the guide for the project page, and have the coordinator say in its
   * conversation what was set up and what to do first. It dispatches nothing by itself.
   */
  const finishAndStart = async () => {
    const origin = scope.current;
    const coordinatorId = draftRef.current?.coordinatorAgentId;
    await finishConfig("board");
    if (!current(origin)) throw stale();
    store.go("project");
    if (coordinatorId)
      void host
        .say(
          { agentId: coordinatorId },
          msg("用两三句话汇报你刚刚搭好了什么、哪些按默认处理，并建议先做哪件事。不要派发任务。"),
        )
        .catch(() => undefined);
  };
  const respondToFirstRun = (itemId: string, answer: string) =>
    enqueue(async (captured) => {
      const selected = base.current?.state?.requests.at(-1);
      if (!selected || (await host.project())?.repoRoot !== captured.root || !current(captured))
        throw stale();
      const item = (await host.inbox()).find(
        (entry) =>
          entry.id === itemId &&
          entry.runId === selected.runId &&
          (!entry.agentId || entry.agentId === selected.agentId),
      );
      if (!current(captured)) throw stale();
      if (!item || item.kind !== "question") throw new Error("ONBOARDING_QUESTION_STALE");
      if ((await host.project())?.repoRoot !== captured.root || !current(captured)) throw stale();
      await host.resolveInbox(item.id, answer);
      const readback = await host.inbox();
      if (!current(captured)) throw stale();
      if (readback.some((entry) => entry.id === item.id && entry.runId === selected.runId))
        throw new Error("ONBOARDING_RESPONSE_READBACK_FAILED");
      client.setQueryData(scopedKey("inbox", captured.root), readback);
      await client.invalidateQueries({ queryKey: ["runs"] });
      return confirm(await host.refreshOnboarding(captured.root!), captured);
    });
  const readyRuntimes = primaryRuntimes.filter(
    (runtime) =>
      runtime.kind !== "oneshot" &&
      runtime.status === "ready" &&
      probeValidity.current.get(runtime.id) !== false,
  );
  const batchOnly = primaryRuntimes.filter((runtime) => runtime.kind === "oneshot");
  const failure =
    local.root === root ? (local.error ?? (query.error ? errorText(query.error) : null)) : null;
  return {
    view,
    receipt,
    draft,
    step: draft?.step ?? "welcome",
    // Connect first, then the first work; the goal is asked with the first work.
    stage:
      draft?.step === "brief" || draft?.step === "ready"
        ? ("first_work" as const)
        : ("connect" as const),
    isPending: query.isPending || (!draft && !failure),
    saving: local.root === root && local.busy > 0,
    error: failure,
    primaryRuntimes,
    readyRuntimes,
    batchOnly,
    scan: { ...scan, primaryRuntimes, readyRuntimes, batchOnly },
    bootstrap: {
      requestId: request?.requestId ?? null,
      runId: runId ?? null,
      request,
      state: phase,
      isLive,
      error: request?.launchError ?? (phase === "failed" ? (liveRun?.summary ?? null) : null),
      events,
      plan,
      pending,
    },
    updateDraft,
    flushDraft,
    reload,
    retry: reload,
    rescan,
    refreshReceipt,
    connect,
    completeContext: (patch: Pick<OnboardingDraft, "goal" | "focus" | "template" | "briefText">) =>
      advance("runtime", { ...patch, intro: false }),
    skipConfig: async () => {
      // Leaving is the person's explicit act: it never waits on, or fails with, the record write
      // (a write racing the guide's own setup used to swallow the click).
      await save({ flow: { skipped: true, dismissed: true } }).catch(() => undefined);
      await store.finishOnboarding();
    },
    finishConfig,
    finishAndStart,
    respondToFirstRun,
    startFirstRun,
    /** Existing codebase: the coordinator reads it and proposes channels, owners and work. */
    buildWorkspace: (sources: string[] = []) =>
      startFirstRun(workspaceBrief(sources), false, "project_plan", {
        inherit: inheritSources(sources),
      }),
    repoKind: repoQuery.data ?? null,
    conversations: conversationsQuery.data ?? [],
    retryFirstRun: (text?: string) => startFirstRun(text, true),
    acceptPlan,
    showAcceptedWork,
    stopFirstRun: () =>
      enqueue(async (captured) => {
        const id = base.current?.state?.requests.at(-1)?.runId;
        if (!id) return;
        await host.stopRun(id);
        return confirm(await host.refreshOnboarding(captured.root!), captured);
      }),
    retryProposal: async () => {
      const origin = scope.current;
      await enqueue(async () => {
        const item = proposalRef.current;
        if (item) await host.resolveInbox(item.id, "dismiss");
      });
      if (!current(origin)) throw stale();
      return startFirstRun(undefined, true);
    },
  };
}
export type OnboardingController = ReturnType<typeof useOnboardingFlow>;

/**
 * The project page's offer to set a project up, for a repository opened in the workbench
 * after the first one: it is shown until the project has a team, or the person says 忽略, which
 * the Host remembers in that project's own guide record.
 */
export function useSetupStrip() {
  const host = useHost(),
    client = useQueryClient(),
    store = useStore();
  const root = store.project?.repoRoot ?? null;
  const query = useOnboardingQuery(root);
  const visible =
    store.windowMode === "workbench" &&
    store.unconfigured &&
    query.isSuccess &&
    !query.data?.state?.flow.dismissed;
  return {
    visible,
    start: () => store.restartOnboarding().catch(() => undefined),
    dismiss: async () => {
      if (!root) return;
      try {
        const view = await host.saveOnboarding(
          { expectedRevision: query.data?.revision ?? null, flow: { dismissed: true } },
          root,
        );
        client.setQueryData(onboardingQueryKey(root), view);
      } catch {
        await query.refetch();
      }
    },
  };
}
