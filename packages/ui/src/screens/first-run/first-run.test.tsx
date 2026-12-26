import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Workbench } from "../../index.js";

/*
 * 欢迎, the whole window when no project is open (32 §12.1): what this machine
 * can already do, and the three ways in — a repository opened before, a plain
 * folder that has to become one, or a URL to clone.
 */

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

async function boot() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: false });
  render(<Workbench host={host} />);
  await screen.findByRole("button", { name: "打开仓库…" });
}

describe("first run", () => {
  it("offers repository entry actions and leaves CLI choice for the project flow", async () => {
    await boot();
    expect(screen.getByRole("button", { name: "从地址克隆…" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "打开仓库…" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Claude Code" })).toBeNull();
  });

  it("opens a repository straight from the recent list", async () => {
    await boot();
    const earlier = (await host.recentProjects())[0]!;

    fireEvent.click(await screen.findByText(earlier.repoRoot));

    await waitFor(async () => expect((await host.project())?.repoRoot).toBe(earlier.repoRoot));
  });

  it("offers to git init a folder that is not a repository, then opens it", async () => {
    await boot();
    host.nextDirectory = "/Users/me/plain-folder";

    fireEvent.click(screen.getByRole("button", { name: "打开仓库…" }));
    await screen.findByText("这个目录还不是 git 仓库");
    expect(await host.project()).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "初始化 git 仓库" }));
    await waitFor(async () =>
      expect((await host.project())?.repoRoot).toBe("/Users/me/plain-folder"),
    );
  });

  it("clones a URL into a directory and opens what lands there", async () => {
    await boot();
    const open = vi.spyOn(host, "openProject");
    fireEvent.click(screen.getByRole("button", { name: "从地址克隆…" }));

    const url = await screen.findByLabelText("仓库地址");
    fireEvent.change(url, { target: { value: "git@github.com:owner/storefront.git" } });
    fireEvent.change(screen.getByLabelText("克隆到"), { target: { value: "/Users/me/code" } });
    fireEvent.click(screen.getByRole("button", { name: "克隆并打开" }));

    await waitFor(async () =>
      expect((await host.project())?.repoRoot).toBe("/Users/me/code/storefront"),
    );
    // A project it creates gets the language the window shows.
    expect(open).toHaveBeenCalledWith("/Users/me/code/storefront", { language: "zh" });
  });
});

it("opens a picked repository directly and retries the same directory after a failed open", async () => {
  await boot();
  const open = vi
    .spyOn(host, "openProject")
    .mockRejectedValueOnce(new Error("storage temporarily unavailable"));
  fireEvent.click(screen.getByRole("button", { name: "打开仓库…" }));
  await screen.findByRole("alert");
  expect(await host.project()).toBeNull();
  expect(open).toHaveBeenCalledWith(host.nextDirectory, { language: "zh" });
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  await screen.findByRole("list", { name: "步骤" });
  expect(open).toHaveBeenCalledTimes(2);
  expect((await host.project())?.repoRoot).toBe(host.nextDirectory);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(await host.runs()).toHaveLength(0);
});
