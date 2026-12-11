import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { Workbench } from "../../index.js";

let host: MockHost;
beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => {
  host?.dispose();
  vi.restoreAllMocks();
});

async function boot(keepAgents = false) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  if (keepAgents) {
    for (const a of await host.agents()) await host.saveAgent({ ...a, role: "worker" });
  } else host.state.agents.clear();
  await host.updateProject({ coordinatorId: null });
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(
    within(screen.getByRole("complementary")).getByRole("button", { name: "总负责" }),
  );
  await screen.findByRole("button", { name: "选择 Codex" });
}

it("keeps a failed connection draft, then binds the coordinator and opens a working conversation", async () => {
  await boot();
  expect(screen.queryByRole("button", { name: "发送" })).toBeNull();
  const probe = vi.spyOn(host, "probeRuntimes");
  fireEvent.click(screen.getByRole("button", { name: "选择 Cursor" }));
  fireEvent.change(screen.getByRole("textbox", { name: "名字" }), { target: { value: "Quinn" } });
  fireEvent.change(screen.getByRole("combobox", { name: "模型" }), {
    target: { value: "custom/model" },
  });
  fireEvent.click(screen.getByRole("button", { name: "连接并开始" }));
  await waitFor(() => expect(probe).toHaveBeenCalledWith(["acp:cursor"]));
  await waitFor(() =>
    expect((screen.getByRole("button", { name: "连接并开始" }) as HTMLButtonElement).disabled).toBe(
      false,
    ),
  );
  expect(await host.agents()).toHaveLength(0);
  expect((screen.getByRole("textbox", { name: "名字" }) as HTMLInputElement).value).toBe("Quinn");
  await host.setRuntimeBinary("acp:cursor", "/fake/cursor-agent");
  fireEvent.click(screen.getByRole("button", { name: "连接并开始" }));
  const send = await screen.findByRole("button", { name: "发送" });
  const created = (await host.agents())[0]!;
  expect(created).toMatchObject({
    name: "Quinn",
    runtime: "acp:cursor",
    provider: "opencode",
    role: "coordinator",
    model: "custom/model",
  });
  expect((await host.project())?.coordinatorId).toBe(created.id);
  const before = (await host.runs()).length;
  fireEvent.change(screen.getByPlaceholderText(/描述一个目标/), {
    target: { value: "整理下一步任务" },
  });
  fireEvent.click(send);
  await waitFor(async () => expect(await host.runs()).toHaveLength(before + 1));
  expect((await host.runs()).at(-1)?.agentId).toBe(created.id);
});

it("retains the setup after a project binding failure and retries without duplicating the Agent", async () => {
  await boot();
  vi.spyOn(host, "updateProject").mockRejectedValueOnce(new Error("project write refused"));
  fireEvent.click(screen.getByRole("button", { name: "选择 Codex" }));
  fireEvent.change(screen.getByRole("textbox", { name: "名字" }), { target: { value: "Finn" } });
  fireEvent.click(screen.getByRole("button", { name: "连接并开始" }));
  await within(screen.getByRole("main")).findByRole("alert");
  const partial = (await host.agents())[0]!;
  expect(partial.name).toBe("Finn");
  expect((await host.project())?.coordinatorId).toBeNull();
  expect(screen.queryByRole("button", { name: "发送" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "连接并开始" }));
  await screen.findByRole("button", { name: "发送" });
  expect(await host.agents()).toHaveLength(1);
  expect((await host.project())?.coordinatorId).toBe(partial.id);
});

it("uses an existing worker as the front Agent without creating a second identity", async () => {
  await boot(true);
  const count = (await host.agents()).length;
  fireEvent.click(screen.getByRole("button", { name: "使用 Bob" }));
  fireEvent.click(screen.getByRole("button", { name: "连接并开始" }));
  await screen.findByRole("button", { name: "发送" });
  expect(await host.agents()).toHaveLength(count);
  expect((await host.project())?.coordinatorId).toBe("bob");
  expect((await host.agents()).find((a) => a.id === "bob")?.role).toBe("coordinator");
});
