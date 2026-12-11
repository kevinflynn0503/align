import { setLang } from "../../lib/i18n.js";
import { MockHost } from "@align/mock";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { Workbench } from "../../index.js";

let host: MockHost;
beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => {
  setLang("zh");
  host?.dispose();
  vi.restoreAllMocks();
});

async function boot(prepare?: (host: MockHost) => Promise<void> | void) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  await prepare?.(host);
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(screen.getByRole("button", { name: /^Agents/ }));
  await screen.findByRole("heading", { name: "小队" });
}

it("offers one CLI choice and saves its selected protocol, role, skills and model", async () => {
  const bounds = new DOMRect(0, 0, 800, 600);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(bounds);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  await boot((h) => {
    h.state.files.set(
      ".agents/skills/ui-review/SKILL.md",
      "---\nname: ui-review\ndescription: Review UI behavior\n---\nReview the interface.",
    );
    const codex = h.state.runtimes.get("codex")!;
    h.state.runtimes.set("oneshot:codex", {
      ...codex,
      id: "oneshot:codex",
      kind: "oneshot",
      name: "Codex · one-shot",
    });
  });
  fireEvent.click(screen.getByRole("button", { name: "新建智能体" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: /^选择 CLI 新建/ }));
  const dialog = within(await screen.findByRole("dialog"));
  expect(dialog.getAllByRole("button", { name: "选择 Codex" })).toHaveLength(1);
  fireEvent.click(dialog.getByRole("button", { name: "选择 Codex" }));
  fireEvent.change(dialog.getByRole("textbox", { name: "名字" }), { target: { value: "Zoe" } });
  fireEvent.click(dialog.getByRole("button", { name: /^更多设置/ }));
  const user = userEvent.setup();
  await user.click(await dialog.findByRole("combobox", { name: "连接方式" }));
  await user.click(await screen.findByRole("option", { name: "一次性执行 · 可用" }));
  fireEvent.change(dialog.getByRole("combobox", { name: "模型" }), {
    target: { value: "gpt-5.5" },
  });
  fireEvent.click(dialog.getByRole("radio", { name: "审查者" }));
  await user.click(dialog.getByRole("combobox", { name: "推理强度" }));
  await user.click(await screen.findByRole("option", { name: /^high$/ }));
  await user.click(await dialog.findByRole("checkbox", { name: "ui-review" }));
  fireEvent.click(dialog.getByRole("button", { name: "创建" }));
  await waitFor(async () =>
    expect((await host.agents()).find((a) => a.name === "Zoe")).toMatchObject({
      runtime: "oneshot:codex",
      provider: "codex",
      role: "reviewer",
      model: "gpt-5.5",
      effort: "high",
      skills: [".agents/skills/ui-review"],
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

it("keeps edited values on a refused save and confirms them only after the retry receipt", async () => {
  await boot(async (h) => {
    h.state.files.set(
      ".agents/skills/review/SKILL.md",
      "---\r\nname: 'review'\r\ndescription: >\r\n  Review code\r\n  before delivery\r\n---\r\nReview.",
    );
    const bob = (await h.agents()).find((a) => a.id === "bob")!;
    await h.saveAgent({
      ...bob,
      runtime: "acp:cursor",
      provider: "opencode",
      skills: [".agents/skills/review"],
    });
  });
  const write = host.updateAgent.bind(host);
  const save = vi.spyOn(host, "updateAgent").mockRejectedValueOnce(new Error("disk unavailable"));
  fireEvent.click(
    within(screen.getByRole("article", { name: "Bob" })).getByRole("button", { name: "成员操作" }),
  );
  fireEvent.click(await screen.findByRole("menuitem", { name: "编辑资料" }));
  const form = within(await screen.findByRole("tabpanel", { name: "设置" }));
  fireEvent.change(form.getByRole("textbox", { name: "名字" }), {
    target: { value: "Bob revised" },
  });
  fireEvent.change(form.getByRole("combobox", { name: "模型" }), {
    target: { value: "custom/model" },
  });
  fireEvent.click(form.getByRole("button", { name: "保存" }));
  await form.findByRole("alert");
  act(() => setLang("en"));
  expect(form.getByRole("textbox", { name: "Name" })).toHaveProperty("value", "Bob revised");
  expect(form.getByRole("alert")).toBeTruthy();
  act(() => setLang("zh"));
  expect((form.getByRole("textbox", { name: "名字" }) as HTMLInputElement).value).toBe(
    "Bob revised",
  );
  expect((await host.agents()).find((a) => a.id === "bob")?.name).toBe("Bob");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  save.mockImplementationOnce(async (...args) => {
    await gate;
    return write(...args);
  });
  fireEvent.click(form.getByRole("button", { name: "保存" }));
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
  expect((await host.agents()).find((a) => a.id === "bob")?.name).toBe("Bob");
  release();
  await waitFor(async () =>
    expect((await host.agents()).find((a) => a.id === "bob")?.name).toBe("Bob revised"),
  );
  expect((await host.agents()).find((a) => a.id === "bob")).toMatchObject({
    name: "Bob revised",
    runtime: "acp:cursor",
    provider: "opencode",
    model: "custom/model",
    skills: [".agents/skills/review"],
  });
});
