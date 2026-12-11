import { MockHost } from "@align/mock";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Workspace } from "@align/contracts";

import { setLang } from "../../lib/i18n.js";
import { Workbench } from "../../index.js";

/*
 * 设置: what the Host stores about the project, and the two choices that are
 * this machine's alone (theme and interface language).
 */

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => {
  setLang("zh");
  delete window.alignDesktop;
  host?.dispose();
});

const sidebar = () => within(document.querySelector("aside")!);
const main = () => within(document.querySelector("main")!);
const section = (title: string) =>
  main().getByRole("heading", { name: title, level: 2 }).closest("section")!;
const category = (name: string) =>
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "设置分类" })).getByRole("button", {
      name: new RegExp(`^${name}`),
    }),
  );

async function boot(prepare?: (host: MockHost) => void) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  prepare?.(host);
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(sidebar().getByRole("button", { name: "设置" }));
  await screen.findByRole("heading", { name: "设置" });
}

describe("settings screen", () => {
  it("renames the project through the Host", async () => {
    await boot();
    category("项目");
    fireEvent.click(main().getByRole("button", { name: "Align" }));
    const input = screen.getByDisplayValue("Align");
    fireEvent.change(input, { target: { value: "画布代理" } });
    fireEvent.blur(input);
    await waitFor(async () => expect((await host.project())?.name).toBe("画布代理"));
  });

  it("rewrites the check commands one per line without splitting on commas", async () => {
    await boot();
    category("项目");
    const project = within(section("项目与仓库"));
    fireEvent.click(project.getByRole("button", { name: "pnpm typecheck · pnpm test" }));
    const input = project.getByRole("textbox", { name: "检查命令" });
    fireEvent.change(input, {
      target: { value: "pnpm lint, then more\n\n pnpm test\npnpm build;x" },
    });
    fireEvent.blur(input);
    await waitFor(async () =>
      expect((await host.project())?.checks).toEqual([
        "pnpm lint, then more",
        "pnpm test",
        "pnpm build;x",
      ]),
    );
  });

  it("writes the worktree setup commands one per line and shows them on one line", async () => {
    await boot();
    category("项目");
    const project = within(section("项目与仓库"));
    const row = project.getByText("工作区准备命令").closest("div")!.parentElement!;
    fireEvent.click(within(row).getByRole("button"));
    const editor = project.getByRole("textbox", { name: "工作区准备命令" });
    fireEvent.change(editor, { target: { value: "pnpm install\n\n  pnpm build  \n" } });
    fireEvent.blur(editor);
    await waitFor(async () =>
      expect((await host.project())?.setup).toEqual(["pnpm install", "pnpm build"]),
    );
    await waitFor(() => expect(project.getByText("pnpm install · pnpm build")).toBeTruthy());
    // the check commands next door are untouched
    expect((await host.project())?.checks).toEqual(["pnpm typecheck", "pnpm test"]);
  });

  it("changes the language the agents write in, which is the Host's business", async () => {
    await boot();
    category("项目");
    fireEvent.click(within(section("智能体")).getByRole("radio", { name: "English" }));
    await waitFor(async () => expect((await host.project())?.language).toBe("en"));
    // the interface itself is untouched: that choice lives on this machine
    expect(screen.getByRole("heading", { name: "设置" })).toBeTruthy();
  });

  it("switches the interface language without telling the Host", async () => {
    await boot();
    const appearance = section("显示与语言");
    const readRecents = vi.spyOn(host, "recentProjects");
    fireEvent.click(within(appearance).getByRole("radio", { name: "English" }));
    await screen.findByRole("heading", { name: "Settings" });
    expect(localStorage.getItem("align.lang")).toBe("en");
    expect(readRecents).not.toHaveBeenCalled();
    expect((await host.project())?.language).toBe("zh");
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Settings categories" })).getByRole("button", {
        name: /^Project/,
      }),
    );
    await screen.findByRole("heading", { name: "Project", level: 1 });
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Settings categories" })).getByRole("button", {
        name: /^General/,
      }),
    );
    fireEvent.click(within(section("Display and language")).getByRole("radio", { name: "中文" }));
    await screen.findByRole("heading", { name: "设置" });
  });

  it("switches the theme and puts it back", async () => {
    await boot();
    const appearance = section("显示与语言");
    fireEvent.click(within(appearance).getByRole("radio", { name: "深色" }));
    await waitFor(() => expect(document.documentElement.dataset["theme"]).toBe("dark"));
    fireEvent.click(within(appearance).getByRole("radio", { name: "跟随系统" }));
    await waitFor(() => expect(document.documentElement.dataset["theme"]).toBe("light"));
  });

  it("switches system notifications off, and offers nothing where no shell can raise one", async () => {
    await boot();
    // in a browser there is no desktop bridge, so the row is not there at all
    expect(within(section("显示与语言")).queryByText("系统通知")).toBeNull();
    cleanup();

    const written: boolean[] = [];
    window.alignDesktop = {
      settings: async () => ({ notifications: true }),
      setSettings: async (patch) => {
        written.push(patch.notifications ?? true);
        return { notifications: patch.notifications ?? true };
      },
    };
    await boot();
    const appearance = within(section("显示与语言"));
    await appearance.findByText("系统通知");
    fireEvent.click(appearance.getByRole("radio", { name: "关" }));
    await waitFor(() => expect(written).toEqual([false]));
  });

  it("shows the desktop quit policy only through the bridge and keeps the confirmed value on failure", async () => {
    let fail = true;
    const written: boolean[] = [];
    window.alignDesktop = {
      settings: async () => ({ notifications: true, stopHostOnQuit: false }),
      setSettings: async (patch) => {
        written.push(patch.stopHostOnQuit ?? false);
        if (fail) {
          fail = false;
          throw new Error("settings are locked");
        }
        return { notifications: true, stopHostOnQuit: patch.stopHostOnQuit ?? false };
      },
    };
    await boot();
    category("后台服务");
    const connection = within(section("后台服务"));
    await connection.findByText("退出应用时停止后台服务");
    fireEvent.click(connection.getByRole("radio", { name: "开" }));
    await connection.findByText("保存失败：settings are locked");
    expect(connection.getByRole("radio", { name: "关" })).toHaveProperty("checked", true);
    fireEvent.click(connection.getByRole("radio", { name: "开" }));
    await waitFor(() =>
      expect(connection.getByRole("radio", { name: "开" })).toHaveProperty("checked", true),
    );
    expect(written).toEqual([true, true]);
  });

  it("shows the remote and writes the merge strategy back to the project", async () => {
    await boot();
    category("项目");
    const project = within(section("项目与仓库"));
    expect(project.getByText(/github\.com/)).toBeTruthy();

    fireEvent.click(project.getByRole("radio", { name: "压缩提交" }));
    await waitFor(async () => expect((await host.project())?.mergeStrategy).toBe("squash"));
  });

  it("writes the inherit sources and auto-start back to the project", async () => {
    await boot();
    category("项目");
    const planning = within(section("规划与拆解"));
    expect(planning.queryByText("频道数量上限偏好")).toBeNull();
    fireEvent.click(planning.getByRole("button", { name: "Codex" }));
    await waitFor(async () =>
      expect((await host.project())?.planning?.inherit?.sources).not.toContain("codex"),
    );
    fireEvent.click(planning.getByRole("radio", { name: "自动" }));
    await waitFor(async () => expect((await host.project())?.planning?.autoDispatch).toBe(true));
  });
});
