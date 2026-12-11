import { MockHost } from "@align/mock";
import type { Area, Task, WorkTypeDefinition } from "@align/contracts";
import { workTypesFromDefinition } from "@align/contracts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Workbench } from "../index.js";
import { statePhase, workIsClosed, workIsRunning } from "./work-types.js";

/*
 * What a state means, in the UI. The declaration below is a `definition.yaml`
 * as a project declares one; every reading here is taken from it through the
 * one authority (`@align/contracts` work-states), so this suite is also what
 * keeps the board, the sidebar, the work rows and the detail answering the same
 * question the same way.
 */

const DEFINITION = {
  state_labels: {
    active: "持续维护",
    paused: "暂停",
    archived: "已归档",
    draft: "待明确",
    ready: "可开始",
    in_progress: "进行中",
    blocked: "有阻塞",
    review: "待审阅或验收",
    done: "已完成",
    canceled: "已取消",
  },
  types: {
    project: {
      label: "项目",
      role: "project",
      states: ["active", "paused", "archived"],
      children: ["module", "task"],
    },
    module: {
      label: "模块",
      role: "scope",
      states: ["active", "paused", "archived"],
      children: ["module", "task"],
    },
    task: {
      label: "执行任务",
      role: "task",
      states: ["draft", "ready", "in_progress", "blocked", "review", "done", "canceled"],
      children: ["task"],
    },
  },
};

const types: WorkTypeDefinition[] = workTypesFromDefinition(DEFINITION);
const taskType = types.find((type) => type.id === "task")!;

describe("what a declared state means", () => {
  it("gives every state of the task type its own reading instead of one bucket", () => {
    expect(taskType.states.map((state) => [state, statePhase(types, state)])).toEqual([
      ["draft", "open"],
      ["ready", "open"],
      ["in_progress", "running"],
      ["blocked", "blocked"],
      ["review", "review"],
      ["done", "done"],
      ["canceled", "canceled"],
    ]);
  });

  it("reads a maintained module as maintained, never as a run in flight", () => {
    expect(statePhase(types, "active")).toBe("maintained");
    expect(workIsRunning(types, { workType: "module", workState: "active" })).toBe(false);
    expect(workIsRunning(types, { workType: "task", workState: "in_progress" })).toBe(true);
  });

  it("answers 'is this over?' the same way for done, canceled and archived", () => {
    expect(workIsClosed(types, { workType: "task", workState: "done" })).toBe(true);
    expect(workIsClosed(types, { workType: "task", workState: "canceled" })).toBe(true);
    expect(workIsClosed(types, { workType: "module", workState: "archived" })).toBe(true);
    expect(workIsClosed(types, { workType: "task", workState: "ready" })).toBe(false);
    // a task with no `.work` state at all still answers by its execution status
    expect(workIsClosed(types, { status: "done" })).toBe(true);
    expect(workIsClosed(types, { status: "todo" })).toBe(false);
  });
});

let host: MockHost;
beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

/**
 * A module with two tasks under it, one of them canceled — and canceled the way
 * the Host used to hand it over, with `status` still saying `todo`. Every screen
 * has to read the state, not the stale status word.
 */
function canceledFixture() {
  localStorage.clear();
  const bounds = new DOMRect(0, 0, 800, 600);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(bounds);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  host = new MockHost({ tickMs: 0, seeded: true });
  const areas: Area[] = [
    {
      id: "root",
      title: "示例产品",
      parentId: null,
      workType: "project",
      workState: "active",
      owner: null,
      ownerLabel: "",
      dir: "",
      summary: "目标：示例",
      docs: [],
      paths: [],
    },
    {
      id: "auth",
      title: "登录与账户",
      parentId: "root",
      workType: "module",
      workState: "active",
      owner: null,
      ownerLabel: "",
      dir: "",
      summary: "目标：登录",
      docs: [],
      paths: [],
    },
  ];
  const tasks: Task[] = [
    ["t-live", "加短信验证码", "ready", "todo"],
    ["t-dropped", "换掉旧验证码服务", "canceled", "todo"],
  ].map(([id, title, workState, status]) => ({
    id: id!,
    title: title!,
    areaId: "auth",
    parentId: null,
    workType: "task",
    workState: workState!,
    status: status as Task["status"],
    assignee: null,
    ownerLabel: "",
    acceptance: "",
    dependsOn: [],
    createdAt: "2026-09-07T00:00:00Z",
    updatedAt: "2026-09-07T00:00:00Z",
  }));
  const project = host.project;
  host.project = async () => ({
    ...(await project())!,
    id: "root",
    dataMode: "workflow",
    workTypes: types,
  });
  host.areas = async () => areas;
  host.tasks = async () => tasks;
  host.agents = async () => [];
  host.runs = async () => [];
  host.inbox = async () => [];
  host.contextResources = async () => [];
  render(<Workbench host={host} />);
}

describe("a canceled node reads the same in every screen", () => {
  it("leaves it out of the sidebar's channel open work count", async () => {
    canceledFixture();
    const aside = within(await screen.findByRole("complementary", { name: "项目导航" }));
    const channel = await aside.findByRole("button", { name: "# 登录与账户" });
    // one of the two tasks is canceled, so one piece of work is still open
    expect(channel.textContent).toContain("1");
  });

  it("counts it as finished in the channel work tree and project cockpit", async () => {
    canceledFixture();
    const user = userEvent.setup();
    const aside = within(await screen.findByRole("complementary", { name: "项目导航" }));
    await user.click(await aside.findByRole("button", { name: "Align", exact: true }));
    expect(await within(screen.getByRole("main")).findByText("已完成 1 / 2")).toBeTruthy();
  });

  it("counts it as finished among the children in the detail", async () => {
    canceledFixture();
    const user = userEvent.setup();
    const aside = within(await screen.findByRole("complementary", { name: "项目导航" }));
    await user.click(await aside.findByRole("button", { name: "# 登录与账户" }));
    await user.click(await within(screen.getByRole("main")).findByText("加短信验证码"));
    const detail = within(await screen.findByRole("complementary", { name: "任务详情" }));
    await user.click(
      within(detail.getByRole("navigation", { name: "所属" })).getByRole("button", {
        name: "登录与账户",
      }),
    );
    const nodeDetail = within(await screen.findByRole("complementary", { name: "节点详情" }));
    expect(await nodeDetail.findByTitle("2 项中完成 1 项")).toBeTruthy();
  });
});
