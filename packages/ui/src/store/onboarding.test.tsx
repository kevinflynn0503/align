import { createOnboardingState, type OnboardingView } from "@align/contracts";
import { MockHost } from "@align/mock";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { HostProvider } from "../host/context.js";
import { onboardingQueryKey } from "../host/queries.js";
import { toRuntimes } from "../host/vm.js";
import { StoreCtx } from "./context.js";
import type { Store } from "./types.js";
import {
  flushOnboardingDrafts,
  importLegacyOnboarding,
  LEGACY_ONBOARDING_KEY,
  reduceProposal,
  useOnboardingFlow,
} from "./onboarding.js";

const hosts: MockHost[] = [];
afterEach(() => {
  cleanup();
  hosts.splice(0).forEach((host) => host.dispose());
  localStorage.clear();
});
const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};
async function setup(ids = ["codex"]) {
  const host = new MockHost({ tickMs: 0, seeded: false });
  hosts.push(host);
  const project = await host.openProject("/onboarding-test");
  const store = {
    project,
    finishOnboarding: vi.fn(async () => {}),
    setChatDraft: vi.fn(),
    go: vi.fn(),
  } as unknown as Store;
  const primary = toRuntimes(await host.runtimes()).filter((runtime) => ids.includes(runtime.id));
  let client!: QueryClient;
  const Scope = ({ children }: { children: ReactNode }) => {
    client = useQueryClient();
    return <StoreCtx.Provider value={store}>{children}</StoreCtx.Provider>;
  };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <HostProvider host={host}>
      <Scope>{children}</Scope>
    </HostProvider>
  );
  const recorded: { runId: string | null; human: readonly string[] }[] = [];
  const flow = renderHook(
    () => {
      const value = useOnboardingFlow(primary);
      recorded.push({
        runId: value.bootstrap.runId,
        human: value.bootstrap.events
          .filter((event) => event.kind === "me")
          .map((event) => event.text),
      });
      return value;
    },
    { wrapper },
  );
  await waitFor(() => expect(flow.result.current.draft).not.toBeNull());
  return { host, root: project.repoRoot, store, flow, client, recorded };
}

test("serialized readback preserves typing made during a save and flushes before project switch", async () => {
  const { host, root, flow } = await setup();
  const save = host.saveOnboarding.bind(host),
    entered = deferred(),
    held = deferred();
  vi.spyOn(host, "saveOnboarding").mockImplementation(async (input, scope) => {
    if (input.draft?.briefText === "first") {
      entered.release();
      await held.promise;
    }
    return save(input, scope);
  });
  let pending!: Promise<OnboardingView>;
  act(() => {
    flow.result.current.updateDraft({ briefText: "first" });
    pending = flow.result.current.flushDraft();
  });
  await entered.promise;
  act(() => flow.result.current.updateDraft({ briefText: "last typing" }));
  await act(async () => {
    held.release();
    await pending;
  });
  expect(flow.result.current.draft?.briefText).toBe("last typing");
  expect((await host.readOnboarding(root)).state?.draft.briefText).toBe("last typing");
  act(() => flow.result.current.updateDraft({ goal: "not yet debounced" }));
  await act(async () => flushOnboardingDrafts(host, root));
  expect((await host.readOnboarding(root)).state?.draft.goal).toBe("not yet debounced");
});

test("double retry shares one in-flight request and an uncertain failure retries the same id", async () => {
  const { host, root, flow } = await setup();
  await act(async () => flow.result.current.connect("codex"));
  act(() => flow.result.current.updateDraft({ briefText: "inspect repository" }));
  await act(async () => flow.result.current.flushDraft());
  const bootstrap = host.bootstrapOnboarding.bind(host),
    entered = deferred(),
    held = deferred();
  const seen: string[] = [];
  let offline = true;
  vi.spyOn(host, "bootstrapOnboarding").mockImplementation(async (input, scope) => {
    seen.push(input.requestId);
    entered.release();
    await held.promise;
    if (offline) throw new Error("transport closed before receipt");
    return bootstrap(input, scope);
  });
  let first!: Promise<OnboardingView>, second!: Promise<OnboardingView>;
  act(() => {
    first = flow.result.current.retryFirstRun();
    second = flow.result.current.retryFirstRun();
  });
  expect(second).toBe(first);
  const failed = expect(first).rejects.toThrow("transport closed");
  await entered.promise;
  await act(async () => {
    held.release();
    await failed;
  });
  offline = false;
  await act(async () => flow.result.current.retryFirstRun());
  expect(seen).toHaveLength(2);
  expect(seen[1]).toBe(seen[0]);
  const actual = await host.readOnboarding(root);
  expect(actual.state?.requests).toHaveLength(1);
  expect(flow.result.current.bootstrap.runId).toBe(actual.state?.requests[0]?.runId);
});

test("legacy import removes only confirmed unchanged bytes and leaves other projects or malformed data", async () => {
  const root = "/legacy",
    raw = JSON.stringify({
      repoRoot: root,
      intro: false,
      goal: "ship",
      focus: null,
      template: "product",
      skipped: false,
      briefText: "kept",
    });
  const view: OnboardingView = {
    revision: "confirmed",
    state: {
      ...createOnboardingState(root, "2026-10-10T00:00:00Z"),
      draft: {
        ...createOnboardingState(root, "2026-10-10T00:00:00Z").draft,
        intro: false,
        goal: "ship",
        template: "product",
        briefText: "kept",
      },
    },
  };
  const api = {
    importOnboarding: vi.fn(async () => ({ view, imported: true })),
    readOnboarding: vi.fn(async () => view),
  };
  localStorage.setItem(LEGACY_ONBOARDING_KEY, raw);
  await importLegacyOnboarding(root, api, { state: null, revision: null }, localStorage);
  expect(localStorage.getItem(LEGACY_ONBOARDING_KEY)).toBeNull();
  localStorage.setItem(LEGACY_ONBOARDING_KEY, raw);
  await importLegacyOnboarding(root, api, view, localStorage);
  expect(localStorage.getItem(LEGACY_ONBOARDING_KEY)).toBe(raw);
  api.importOnboarding.mockImplementation(async () => {
    localStorage.setItem(LEGACY_ONBOARDING_KEY, "new bytes");
    return { view, imported: true };
  });
  await importLegacyOnboarding(root, api, { state: null, revision: null }, localStorage);
  expect(localStorage.getItem(LEGACY_ONBOARDING_KEY)).toBe("new bytes");
  api.importOnboarding.mockClear();
  for (const bytes of ["{broken", raw.replace('"/legacy"', '"/other"')]) {
    localStorage.setItem(LEGACY_ONBOARDING_KEY, bytes);
    await importLegacyOnboarding(root, api, { state: null, revision: null }, localStorage);
    expect(localStorage.getItem(LEGACY_ONBOARDING_KEY)).toBe(bytes);
  }
  expect(api.importOnboarding).not.toHaveBeenCalled();
});

test("runtime probe failures do not validate cached readiness and a rescan preserves the selection", async () => {
  const { host, flow } = await setup();
  act(() =>
    flow.result.current.updateDraft({
      runtimeId: "codex",
      model: "chosen model",
    }),
  );
  await act(async () => flow.result.current.flushDraft());
  vi.spyOn(host, "probeRuntimes").mockRejectedValue(new Error("probe unavailable"));
  act(() => flow.result.current.rescan(["codex"]));
  await waitFor(() => expect(flow.result.current.scan.probing).toBe(false));
  expect(flow.result.current.readyRuntimes).toEqual([]);
  expect(flow.result.current.draft).toMatchObject({
    runtimeId: "codex",
    model: "chosen model",
  });
  await expect(flow.result.current.connect("codex")).rejects.toThrow(
    "ONBOARDING_RUNTIME_NOT_READY",
  );
});

test("a late read cannot roll back a confirmed revision before the next action", async () => {
  const { host, root, flow, client } = await setup();
  const old = await host.readOnboarding(root),
    read = host.readOnboarding.bind(host);
  const entered = deferred(),
    held = deferred();
  vi.spyOn(host, "readOnboarding").mockImplementationOnce(async () => {
    entered.release();
    await held.promise;
    return old;
  });
  let pending!: Promise<void>;
  act(() => {
    pending = client.invalidateQueries({ queryKey: onboardingQueryKey(root) });
  });
  await entered.promise;
  await act(async () =>
    flow.result.current.completeContext({
      goal: "new goal",
      focus: "ship",
      template: "delivery",
      briefText: "Keep this objective",
    }),
  );
  await act(async () => {
    held.release();
    await pending;
  });
  expect(flow.result.current.draft?.goal).toBe("new goal");
  act(() => flow.result.current.updateDraft({ template: "research" }));
  await act(async () => flow.result.current.flushDraft());
  expect((await read(root)).state?.draft).toMatchObject({
    goal: "new goal",
    focus: "ship",
    template: "research",
  });
});

test("project changes ignore old callbacks and never expose the previous project's draft", async () => {
  const { host, root, flow, store } = await setup();
  const save = host.saveOnboarding.bind(host),
    entered = deferred(),
    held = deferred();
  vi.spyOn(host, "saveOnboarding").mockImplementation(async (input, scope) => {
    if (input.draft?.goal === "old project") {
      entered.release();
      await held.promise;
    }
    return save(input, scope);
  });
  let pending!: Promise<OnboardingView>;
  act(() => {
    flow.result.current.updateDraft({ goal: "old project" });
    pending = flow.result.current.flushDraft();
  });
  const rejected = expect(pending).rejects.toThrow();
  await entered.promise;
  const newRoot = "/different-project",
    read = host.readOnboarding.bind(host),
    readHeld = deferred();
  vi.spyOn(host, "readOnboarding").mockImplementation(async (scope) => {
    if (scope === newRoot) await readHeld.promise;
    return read(scope);
  });
  await act(async () => {
    Object.assign(store, { project: await host.openProject(newRoot) });
    flow.rerender();
  });
  expect(flow.result.current.draft).toBeNull();
  await act(async () => {
    held.release();
    await rejected;
    readHeld.release();
  });
  await waitFor(() => expect(flow.result.current.receipt?.repoRoot).toBe(newRoot));
  expect(flow.result.current.draft?.goal).toBeNull();
  expect((await read(newRoot)).state?.draft.goal).toBeNull();
  expect(root).not.toBe(newRoot);
});

test("fast primary results appear before a slow probe and late epochs cannot restore failed readiness", async () => {
  const { host, flow } = await setup(["claude", "codex"]);
  const probe = host.probeRuntimes.bind(host),
    held = deferred();
  vi.spyOn(host, "probeRuntimes").mockImplementation(async (ids) => {
    if (ids?.[0] === "claude") await held.promise;
    return probe(ids);
  });
  act(() => flow.result.current.rescan());
  await waitFor(() =>
    expect(flow.result.current.readyRuntimes.map((row) => row.id)).toEqual(["codex"]),
  );
  expect(flow.result.current.scan.probing).toBe(true);
  await waitFor(() => expect(flow.result.current.scan.timedOut).toBe(true), { timeout: 5500 });
  act(() => flow.result.current.rescan(["codex"]));
  await waitFor(() => expect(flow.result.current.scan.probing).toBe(false));
  const epoch = flow.result.current.scan.epoch;
  await act(async () => {
    held.release();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(flow.result.current.scan.epoch).toBe(epoch);
  expect(flow.result.current.readyRuntimes.map((row) => row.id)).toEqual(["codex"]);
}, 10_000);

test("retry never relabels the previous Run's stream as the new Run", async () => {
  const { flow, recorded } = await setup();
  await act(async () => flow.result.current.connect("codex"));
  await act(async () => flow.result.current.startFirstRun("first scoped instruction"));
  await waitFor(() =>
    expect(
      flow.result.current.bootstrap.events.some(
        (event) => event.kind === "me" && event.text === "first scoped instruction",
      ),
    ).toBe(true),
  );
  const firstId = flow.result.current.bootstrap.runId;
  await act(async () => flow.result.current.retryFirstRun("second scoped instruction"));
  const secondId = flow.result.current.bootstrap.runId;
  expect(secondId).not.toBe(firstId);
  await waitFor(() =>
    expect(
      flow.result.current.bootstrap.events.some(
        (event) => event.kind === "me" && event.text === "second scoped instruction",
      ),
    ).toBe(true),
  );
  expect(
    recorded
      .filter((entry) => entry.runId === secondId)
      .every((entry) => !entry.human.includes("first scoped instruction")),
  ).toBe(true);
});

test("first-run answers reject foreign Runs and a changed Host project before mutating", async () => {
  const { host, flow, client } = await setup();
  await act(async () => flow.result.current.connect("codex"));
  vi.spyOn(host.agentsRuntime, "propose").mockImplementation(() => undefined);
  await act(async () => flow.result.current.startFirstRun("inspect only"));
  const request = flow.result.current.bootstrap.request!;
  const item = {
    id: "own-question",
    kind: "question" as const,
    runId: request.runId,
    agentId: request.agentId,
    taskId: null,
    createdAt: request.allocatedAt,
    title: "Which file?",
    body: "Pick a file",
    options: ["README"],
  };
  host.state.inbox.set(item.id, item);
  host.state.inbox.set("foreign", { ...item, id: "foreign", runId: "other-run" });
  await act(async () => client.invalidateQueries({ queryKey: ["inbox"] }));
  await waitFor(() =>
    expect(flow.result.current.bootstrap.pending.map((event) => event.id)).toEqual([item.id]),
  );
  const resolve = vi.spyOn(host, "resolveInbox");
  await act(async () => {
    await expect(flow.result.current.respondToFirstRun("foreign", "README")).rejects.toThrow();
  });
  expect(resolve).not.toHaveBeenCalled();
  await host.openProject("/another-project");
  await act(async () => {
    await expect(flow.result.current.respondToFirstRun(item.id, "README")).rejects.toThrow();
  });
  expect(resolve).not.toHaveBeenCalled();
});

test("the coordinator keeps the effort chosen when it is connected", async () => {
  const { host, flow } = await setup();
  await act(async () => flow.result.current.connect("codex", "Lead", { effort: "high" }));
  const saved = (await host.agents()).find((agent) => agent.role === "coordinator");
  expect(saved?.effort).toBe("high");
});

test("building a workspace asks for the chosen sources and nothing else", async () => {
  const { flow, host } = await setup();
  await act(async () => flow.result.current.connect("codex"));
  vi.spyOn(host.agentsRuntime, "propose").mockImplementation(() => undefined);
  await act(async () => flow.result.current.buildWorkspace(["git", "codex"]));
  const request = flow.result.current.bootstrap.request!;
  expect(request.intent).toBe("project_plan");
  // The Host collects the history for exactly these sources; the text only names them.
  expect(request.options.inherit).toEqual(["todo", "git", "codex"]);
  expect(request.brief).toContain("Codex");
  expect(request.brief).not.toContain("Claude Code");
});

test("a reduced plan keeps chosen areas with their parents and only tasks that still have a home", () => {
  const area = (id: string, parentId: string | null) => ({
    id,
    title: id,
    parentId,
    owner: null,
    paths: [],
    summary: "",
    docs: [],
  });
  const task = (id: string, areaId: string) => ({
    id,
    title: id,
    areaId,
    parentId: null,
    acceptance: "done",
  });
  const plan = {
    areas: [area("a", null), area("b", "a"), area("c", null)],
    tasks: [task("t1", "b"), task("t2", "c"), task("t3", "existing")],
  };
  const reduced = reduceProposal(plan, { areaIds: ["b"], taskIds: ["t1", "t2", "t3"] });
  expect(reduced.areas.map((entry) => entry.id)).toEqual(["a", "b"]);
  expect(reduced.tasks.map((entry) => entry.id)).toEqual(["t1", "t3"]);
});
