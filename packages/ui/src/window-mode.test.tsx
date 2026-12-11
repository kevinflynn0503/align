import { MockHost } from "@align/mock";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
  type RenderResult,
} from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { Workbench } from "./index.js";

/*
 * The window is in one of three modes — no project, guide, workbench — and only
 * explicit actions move between them (flow-audit §2). One journey per arrow.
 */

let host: MockHost;
let view: RenderResult | undefined;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => {
  view?.unmount();
  host?.dispose();
});

async function boot(seeded = true) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded });
  view = render(<Workbench host={host} />);
  return seeded ? await sidebarOf() : null;
}
const sidebarOf = async () =>
  within(await screen.findByRole("complementary", { name: "项目导航" }));
const inGuide = () => screen.findByRole("button", { name: "退出引导" });
const notInGuide = () =>
  waitFor(() => expect(screen.queryByRole("button", { name: "退出引导" })).toBeNull());
const menuItem = async (name: string) => within(await screen.findByRole("menu")).getByText(name);
/** The project about to open has no Agent: the mock keeps one agent list for every project. */
const withoutAgents = async () => {
  host.state.agents.clear();
  host.bus.emit("agents");
};
const others = async () => {
  const current = (await host.project())!.repoRoot;
  return (await host.recentProjects()).filter((r) => r.repoRoot !== current);
};

/** Adds a repository the window has never listed through the sidebar's project menu: it opens in the workbench. */
async function openNewProject() {
  await withoutAgents();
  host.nextDirectory = "/Users/me/never-listed";
  const sidebar = await sidebarOf();
  fireEvent.click(sidebar.getByRole("button", { name: "添加项目" }));
  fireEvent.click(await menuItem("打开本地仓库…"));
  await waitFor(async () =>
    expect((await host.project())!.repoRoot).toBe("/Users/me/never-listed"),
  );
}
const setupStrip = () => screen.findByRole("status", { name: "搭建项目" });

/** The project page's strip is the way into the guide for a later project. */
async function addNewProject() {
  await openNewProject();
  fireEvent.click(within(await setupStrip()).getByRole("button", { name: "让总负责搭建" }));
  await inGuide();
}

describe("window mode", () => {
  it("opens a repository that was not listed before in the workbench, with an offer to set it up", async () => {
    await boot();
    await openNewProject();
    await notInGuide();
    expect(await sidebarOf()).toBeTruthy();
    expect(within(await setupStrip()).getByText("这个项目还没有搭好")).toBeTruthy();
  });

  it("starts the guide for that project from the card's 让总负责搭建", async () => {
    await boot();
    await addNewProject();
    expect((await host.project())!.repoRoot).toBe("/Users/me/never-listed");
    expect((await host.readOnboarding("/Users/me/never-listed")).state?.draft.intro).toBe(true);
  });

  it("remembers 暂不 for that project, across a reload, and offers nothing to the others", async () => {
    await boot();
    await openNewProject();
    fireEvent.click(within(await setupStrip()).getByRole("button", { name: "暂不" }));
    await waitFor(() => expect(screen.queryByRole("status", { name: "搭建项目" })).toBeNull());
    expect((await host.readOnboarding("/Users/me/never-listed")).state?.flow.dismissed).toBe(true);
    view!.unmount();
    view = render(<Workbench host={host} />);
    await sidebarOf();
    expect(screen.queryByRole("status", { name: "搭建项目" })).toBeNull();
    await notInGuide();
  });

  it("opens a repository from a window with no project in the guide", async () => {
    await boot(false);
    fireEvent.click(await screen.findByRole("button", { name: "side-project" }));
    await inGuide();
  });

  it("leaves the guide for the workbench with 退出引导", async () => {
    await boot();
    await addNewProject();
    fireEvent.click(await inGuide());
    await notInGuide();
    expect(await sidebarOf()).toBeTruthy();
  });

  it("keeps the guide after a reload until it is left", async () => {
    await boot();
    await addNewProject();
    view!.unmount();
    view = render(<Workbench host={host} />);
    await inGuide();
    fireEvent.click(await inGuide());
    await notInGuide();
    view.unmount();
    view = render(<Workbench host={host} />);
    await sidebarOf();
    await notInGuide();
  });

  it("stays in the guide when another project is picked, and shows that project's own state", async () => {
    await boot();
    await addNewProject();
    const configured = (await others()).find((r) => r.name === "storefront")!;
    // storefront was set up in an earlier session: its guide record says so
    await host.openProject(configured.repoRoot);
    const record = await host.readOnboarding(configured.repoRoot);
    await host.saveOnboarding(
      {
        expectedRevision: record.revision,
        draft: { intro: false },
        flow: { dismissed: true, configurationCompleted: true },
      },
      configured.repoRoot,
    );
    await host.openProject("/Users/me/never-listed");
    await waitFor(async () =>
      expect((await host.project())!.repoRoot).toBe("/Users/me/never-listed"),
    );
    // the project changes under the guide (the preview shows no sidebar to click while it is open)
    await host.openProject(configured.repoRoot);
    await waitFor(async () => expect((await host.project())!.repoRoot).toBe(configured.repoRoot));
    expect(await inGuide()).toBeTruthy();
    // a project that already has its team is shown as ready, not asked to set up again
    expect(await screen.findByRole("button", { name: "进入工作台" })).toBeTruthy();
    // and the person can still choose to set it up again
    fireEvent.click(screen.getByRole("button", { name: "重新搭建" }));
    expect(await screen.findByRole("list", { name: "步骤" })).toBeTruthy();
  });

  it("stays in the workbench when another project is picked, even an unconfigured one", async () => {
    const sidebar = (await boot())!;
    const next = (await others())[0]!;
    await withoutAgents();
    fireEvent.click(sidebar.getByRole("button", { name: next.name }));
    await waitFor(async () => expect((await host.project())!.repoRoot).toBe(next.repoRoot));
    await notInGuide();
    const strip = within(await screen.findByRole("status", { name: "搭建项目" }));
    expect(strip.getByRole("button", { name: "让总负责搭建" })).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "项目导航" })).toBeTruthy();
  });

  it("enters the guide from the unconfigured-project strip", async () => {
    const sidebar = (await boot())!;
    const next = (await others())[0]!;
    await withoutAgents();
    fireEvent.click(sidebar.getByRole("button", { name: next.name }));
    const strip = within(await screen.findByRole("status", { name: "搭建项目" }));
    fireEvent.click(strip.getByRole("button", { name: "让总负责搭建" }));
    await inGuide();
  });

  it("enters the guide again from the project menu", async () => {
    const sidebar = (await boot())!;
    fireEvent.click(sidebar.getByRole("button", { name: "Align 的选项" }));
    fireEvent.click(await menuItem("重新体验首次上手"));
    await inGuide();
  });

  it("shows no project when the open one is removed, from the workbench or the guide", async () => {
    const sidebar = (await boot())!;
    fireEvent.click(sidebar.getByRole("button", { name: "Align 的选项" }));
    fireEvent.click(await menuItem("从列表移除"));
    fireEvent.click(await screen.findByRole("button", { name: "移除" }));
    expect(await screen.findByRole("button", { name: "打开仓库…" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "退出引导" })).toBeNull();
  });

  it("shows a placeholder in the guide and the same sidebar, with its actions, once it is left", async () => {
    await boot();
    await addNewProject();
    expect(await screen.findByRole("heading", { name: "先在左侧完成配置" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "项目导航" })).toBeNull();
    fireEvent.click(await inGuide());
    const sidebar = await sidebarOf();
    expect(sidebar.getAllByRole("button", { name: "新建" }).length).toBeGreaterThan(0);
    expect(sidebar.getByRole("button", { name: "添加项目" })).toBeTruthy();
  });
});

describe("row actions", () => {
  it("the chevron folds and unfolds a project's channels", async () => {
    const sidebar = (await boot())!;
    expect(sidebar.getByRole("button", { name: "# 登录与账户" })).toBeTruthy();
    fireEvent.click(sidebar.getByRole("button", { name: "收起 Align" }));
    await waitFor(() => expect(sidebar.queryByRole("button", { name: "# 登录与账户" })).toBeNull());
    fireEvent.click(sidebar.getByRole("button", { name: "展开 Align" }));
    expect(await sidebar.findByRole("button", { name: "# 登录与账户" })).toBeTruthy();
  });

  it("rest hidden and come forward on keyboard focus or pointer", async () => {
    const sidebar = (await boot())!;
    const actions = sidebar.getByRole("group", { name: "Align 的操作" });
    expect(actions.getAttribute("data-visible")).toBe("false");

    sidebar.getByRole("button", { name: "Align" }).focus();
    await waitFor(() => expect(actions.getAttribute("data-visible")).toBe("true"));
    // the actions themselves can be reached and used by keyboard
    const menu = within(actions).getByRole("button", { name: "Align 的选项" });
    menu.focus();
    expect(actions.getAttribute("data-visible")).toBe("true");
    menu.blur();
    await waitFor(() => expect(actions.getAttribute("data-visible")).toBe("false"));

    fireEvent.mouseEnter(actions.parentElement!);
    expect(actions.getAttribute("data-visible")).toBe("true");
    fireEvent.mouseLeave(actions.parentElement!);
    expect(actions.getAttribute("data-visible")).toBe("false");
  });

  it("stay while the row's menu is open", async () => {
    const sidebar = (await boot())!;
    const actions = sidebar.getByRole("group", { name: "Align 的操作" });
    fireEvent.click(within(actions).getByRole("button", { name: "Align 的选项" }));
    await screen.findByRole("menu");
    expect(actions.getAttribute("data-visible")).toBe("true");
  });

  it("switching projects keeps every project in its place in the sidebar", async () => {
    const sidebar = (await boot())!;
    const order = () =>
      ["storefront", "Align"].toSorted((a, b) =>
        sidebar
          .getByRole("button", { name: a })
          .compareDocumentPosition(sidebar.getByRole("button", { name: b })) &
        Node.DOCUMENT_POSITION_FOLLOWING
          ? -1
          : 1,
      );
    // storefront was added first, so it stays above Align whichever of the two is open —
    // in every render of the switch, not only once it has settled
    await waitFor(() => expect(order()).toEqual(["storefront", "Align"]));
    const seen = new Set<string>();
    const rows = () =>
      ["storefront", "Align"].filter((name) => sidebar.queryByRole("button", { name })).join(",");
    const observer = new MutationObserver(() => seen.add(rows()));
    observer.observe(document.body, { childList: true, subtree: true });
    fireEvent.click(sidebar.getByRole("button", { name: "storefront" }));
    await waitFor(async () => expect((await host.project())!.name).toBe("storefront"));
    await waitFor(() => expect(order()).toEqual(["storefront", "Align"]));
    observer.disconnect();
    // a frame that showed only the open project is the jump
    expect([...seen].filter((r) => r !== "storefront,Align" && r !== "")).toEqual([]);
  });

  it("keeps several projects expanded: switching leaves the last one open, the chevron opens another in place", async () => {
    const sidebar = (await boot())!;
    // a channel of the open project shows under it
    expect(await sidebar.findByRole("button", { name: "# 登录与账户" })).toBeTruthy();
    // the chevron opens storefront's channels without leaving Align
    fireEvent.click(sidebar.getByRole("button", { name: "展开 storefront" }));
    expect(await sidebar.findByRole("button", { name: "# 结账" })).toBeTruthy();
    expect((await host.project())!.name).toBe("Align");
    // its name opens it; Align stays expanded
    fireEvent.click(sidebar.getByRole("button", { name: "storefront" }));
    await waitFor(async () => expect((await host.project())!.name).toBe("storefront"));
    expect(await sidebar.findByRole("button", { name: "# 登录与账户" })).toBeTruthy();
  });
});

afterEach(cleanup);
