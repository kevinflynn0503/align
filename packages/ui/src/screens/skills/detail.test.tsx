import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor, within, cleanup } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { MockHost } from "@align/mock";
import { StoreProvider } from "../../store/index.js";
import { useSkillLibrary } from "../../store/actions/skills.js";
import { CreateSkill } from "./create.js";
import { SkillDetail } from "./detail.js";
import { AgentNativeSkills } from "./native-skills.js";
const hosts: MockHost[] = [];
afterEach(() => {
  cleanup();
  for (const host of hosts.splice(0)) host.dispose();
  vi.restoreAllMocks();
});
async function createHost() {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0, seeded: true });
  hosts.push(host);
  return host;
}
async function fixture(files = new Map<string, string>()) {
  const host = await createHost();
  for (const [path, content] of files) host.state.files.set(path, content);
  function Harness() {
    const [name, setName] = useState<string | null>(null),
      query = useSkillLibrary(),
      item = query.data?.items.find((item) => item.name === name);
    return item ? (
      <SkillDetail item={item} onBack={() => setName(null)} />
    ) : (
      <CreateSkill onClose={() => undefined} onCreated={setName} />
    );
  }
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <Harness />
      </StoreProvider>
    </MantineProvider>,
  );
  return host;
}
test("creates a manual Skill then edits a support file through preview, save, readback and history", async () => {
  const library = await fixture();
  fireEvent.click(screen.getByRole("button", { name: /手工创建/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "Skill 名称" }), {
    target: { value: "review" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Skill 用途" }), {
    target: { value: "Review changes" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Skill 指令" }), {
    target: { value: "Read the diff." },
  });
  fireEvent.click(screen.getByRole("button", { name: "创建" }));
  fireEvent.click(await screen.findByRole("button", { name: "编辑文件" }));
  fireEvent.change(screen.getByRole("textbox", { name: "新文件路径" }), {
    target: { value: "docs/checklist.md" },
  });
  fireEvent.click(screen.getByRole("button", { name: "新增支持文件" }));
  fireEvent.change(screen.getByRole("textbox", { name: "编辑 Skill 文件" }), {
    target: { value: "# Checklist\nVerify behavior." },
  });
  fireEvent.click(screen.getByRole("button", { name: "预览并保存" }));
  const review = within(await screen.findByRole("region", { name: "Skill 更新预览" }));
  await waitFor(() =>
    expect(review.getByLabelText("修改后").textContent).toContain("Verify behavior"),
  );
  fireEvent.click(review.getByRole("button", { name: "应用更新" }));
  await waitFor(async () =>
    expect(
      (await library.skillFile({ name: "review", path: "docs/checklist.md" })).content,
    ).toContain("Verify behavior"),
  );
  await waitFor(() => expect(screen.queryByRole("button", { name: "放弃修改" })).toBeNull());
  fireEvent.click(screen.getByRole("radio", { name: "历史" }));
  expect(
    (await library.skillLibrary()).items.find((i) => i.name === "review")?.history,
  ).toHaveLength(1);
});

test("a dirty draft survives file switching and cannot overwrite a newer library revision", async () => {
  const library = await fixture();
  fireEvent.click(screen.getByRole("button", { name: /手工创建/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "Skill 名称" }), {
    target: { value: "review" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Skill 用途" }), {
    target: { value: "Review" },
  });
  fireEvent.click(screen.getByRole("button", { name: "创建" }));
  fireEvent.click(await screen.findByRole("button", { name: "编辑文件" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("textbox", { name: "编辑 Skill 文件" }) as HTMLTextAreaElement).value,
    ).toContain("name:"),
  );
  const original = (await library.skillLibrary()).items.find((i) => i.name === "review")!;
  fireEvent.change(screen.getByRole("textbox", { name: "编辑 Skill 文件" }), {
    target: { value: "---\nname: review\ndescription: Review\n---\nMy draft" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "新文件路径" }), {
    target: { value: "notes.md" },
  });
  fireEvent.click(screen.getByRole("button", { name: "新增支持文件" }));
  fireEvent.click(
    within(screen.getByRole("tree", { name: "Skill 文件树" })).getByRole("button", {
      name: "SKILL.md",
    }),
  );
  expect(
    (screen.getByRole("textbox", { name: "编辑 Skill 文件" }) as HTMLTextAreaElement).value,
  ).toContain("My draft");
  const other = await library.previewSkillUpdate({
    name: "review",
    expectedRevision: original.lock.revision!,
    edits: [{ op: "put", path: "remote.md", content: "other editor" }],
  });
  await library.applySkillUpdate({
    name: "review",
    sha: other.nextSha,
    previewId: other.previewId!,
  });
  fireEvent.click(screen.getByRole("button", { name: "预览并保存" }));
  await screen.findByRole("alert");
  expect(
    (screen.getByRole("textbox", { name: "编辑 Skill 文件" }) as HTMLTextAreaElement).value,
  ).toContain("My draft");
  expect((await library.skillFile({ name: "review", path: "remote.md" })).content).toBe(
    "other editor",
  );
  expect((await library.skillFile({ name: "review", path: "SKILL.md" })).content).not.toContain(
    "My draft",
  );
});

test("a local import reveals its captured files before adding anything to the library", async () => {
  const library = await fixture(
    new Map([
      ["/source/SKILL.md", "---\nname: review\ndescription: Review\n---\nInspect first.\n"],
      ["/source/docs/help.md", "Supporting instructions"],
    ]),
  );
  fireEvent.click(screen.getByRole("button", { name: /本地目录或压缩包/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "Skill 本地目录" }), {
    target: { value: "/source" },
  });
  fireEvent.click(screen.getByRole("button", { name: "导入" }));
  const preview = within(await screen.findByRole("region", { name: "Skill 更新预览" }));
  await waitFor(() =>
    expect(preview.getByLabelText("修改后").textContent).toContain("Inspect first"),
  );
  expect((await library.skillLibrary()).items.some((i) => i.name === "review")).toBe(false);
  fireEvent.click(preview.getByRole("button", { name: "应用更新" }));
  await screen.findByRole("button", { name: "编辑文件" });
  expect((await library.skillFile({ name: "review", path: "docs/help.md" })).content).toBe(
    "Supporting instructions",
  );
});

test("native exclusions remain unknown while discovery is pending or fails, and become stale only after a successful snapshot", async () => {
  let reject!: (reason: Error) => void;
  const pending = new Promise<import("@align/contracts").RuntimeSkills>((_resolve, fail) => {
    reject = fail;
  });
  const host = await createHost();
  const discover = vi.spyOn(host, "runtimeSkills").mockReturnValueOnce(pending).mockResolvedValue({
    inventoryId: "new",
    runtimeId: "codex",
    scopeId: "scope",
    capturedAt: "2026-10-11",
    status: "ready",
    warnings: [],
    items: [],
  });
  const updateAgent = vi.spyOn(host, "updateAgent");
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <AgentNativeSkills
          agentId="agent"
          runtimeId="codex"
          disabled={[
            {
              runtimeId: "codex",
              scopeId: "scope",
              root: "provider",
              key: "review",
              name: "review",
            },
          ]}
        />
      </StoreProvider>
    </MantineProvider>,
  );
  expect(screen.queryByRole("button", { name: "移除失效规则" })).toBeNull();
  await waitFor(() => expect(discover).toHaveBeenCalled());
  reject(new Error("unreadable inventory"));
  await screen.findByRole("alert");
  expect(screen.queryByRole("button", { name: "移除失效规则" })).toBeNull();
  expect(updateAgent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "刷新" }));
  await screen.findByRole("button", { name: "移除失效规则" });
  expect(updateAgent).not.toHaveBeenCalled();
});
