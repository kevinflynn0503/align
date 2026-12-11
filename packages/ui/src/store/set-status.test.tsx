import { MockHost } from "@align/mock";
import type { Task, WorkTypeDefinition } from "@align/contracts";
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { WorkRow } from "../components/rows/work-row.js";
import { StoreProvider, useStore } from "../store.js";

/*
 * Who turns one of the five execution statuses into a project's own word. None
 * of the five is a state a project declares, so `setStatus` sends `status` and
 * the Host — the side that holds the declaration — resolves it. The project
 * below declares the research template's words on its task type, so a UI that
 * still translated for itself would write `in_progress`: a state this project
 * does not have.
 */

const RESEARCH_WORDS = ["question", "investigating", "concluded"];
const RESEARCH_LABELS = { question: "待研究", investigating: "研究中", concluded: "已形成结论" };

const TASK = "t-captcha-sms";
let host: MockHost;
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

function Harness() {
  const s = useStore();
  const task = s.helpers.taskById(TASK);
  return (
    <>
      {task && <WorkRow task={task} />}
      <output aria-label="error">{s.lastError ?? ""}</output>
    </>
  );
}

/**
 * The task carries no `.work` state yet, which is the case whose picker offers
 * the five statuses and so reaches `setStatus` at all.
 */
function boot() {
  localStorage.clear();
  // Floating UI hides a dropdown that happy-dom reports as clipped; give it a viewport
  const bounds = new DOMRect(0, 0, 800, 600);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(bounds);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  host = new MockHost({ tickMs: 0, seeded: true });
  const project = host.state.project!;
  const workTypes: WorkTypeDefinition[] = (project.workTypes ?? []).map((type) =>
    type.id === "task" ? { ...type, states: RESEARCH_WORDS, stateLabels: RESEARCH_LABELS } : type,
  );
  host.state.project = { ...project, workTypes };
  const { workState: _stateless, ...task } = host.state.tasks.get(TASK)!;
  host.state.tasks.set(TASK, { ...task, status: "todo" });
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <Harness />
      </StoreProvider>
    </MantineProvider>,
  );
}

const stored = async (): Promise<Task> => (await host.tasks()).find((t) => t.id === TASK)!;

it("sends the status and lets the Host land the state this project declares for it", async () => {
  boot();
  const row = await screen.findByRole("button", { name: "加短信验证码" });
  fireEvent.click(within(row).getByRole("button", { name: /^状态：/ }));
  fireEvent.click(await screen.findByRole("option", { name: "运行中" }));
  await waitFor(async () =>
    expect(await stored()).toMatchObject({ workState: "investigating", status: "running" }),
  );
  // and the row reads it back in the project's own word, not in the status word
  expect(
    within(await screen.findByRole("button", { name: "加短信验证码" })).getByRole("button", {
      name: /^状态：\s*研究中$/,
    }),
  ).toBeTruthy();
});

it("refuses a status this project declares no state for, saying so, and changes nothing", async () => {
  boot();
  const row = await screen.findByRole("button", { name: "加短信验证码" });
  fireEvent.click(within(row).getByRole("button", { name: /^状态：/ }));
  fireEvent.click(await screen.findByRole("option", { name: "等你处理" }));
  await waitFor(() =>
    expect(screen.getByLabelText("error").textContent).toMatch(/no state for task status waiting/),
  );
  expect(await stored()).toMatchObject({ status: "todo" });
  expect((await stored()).workState).toBeUndefined();
});
