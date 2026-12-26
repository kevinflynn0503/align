import { MockHost } from "@align/mock";
import { makeDocumentAnchor, type HostConnectionState } from "@align/contracts";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Workbench } from "../../index.js";

/* The file screen: the Markdown surface, the source editor, and what a save has to survive. */

const NOTES = ".work/project/notes.md";
const DECISIONS = ".work/project/decisions.md";
const OPTIONS = ".work/project/options.yaml";

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

const sidebar = () => within(screen.getByRole("complementary", { name: "项目导航" }));
// prettier-ignore
const state = (status: HostConnectionState["status"], epoch: number, repoRoot: string): HostConnectionState => ({ status, epoch, repoRoot, retryable: status !== "ready", reason: null, changedAt: "test" });

async function boot(file: string, prepare?: (host: MockHost) => void) {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  // These cases exercise registered document editing, not the dedicated Notes surface.
  for (const [from, to] of [
    [".work/notes/auth.md", NOTES],
    [".work/decisions/auth.md", DECISIONS],
  ] as const) {
    await host.writeFile(to, await host.readFile(from));
    host.state.files.delete(from);
  }
  await host.writeFile(OPTIONS, "quality: balanced\n");
  host.contextResources = async () =>
    [NOTES, DECISIONS, OPTIONS].map((path) => ({
      id: path,
      title:
        path === NOTES ? "notes.md" : path === DECISIONS ? "decisions.md" : path.split("/").at(-1)!,
      path,
      kind: "document",
      ownerId: null,
      state: "reference",
    }));
  prepare?.(host);
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(sidebar().getByRole("button", { name: "Align" }));
  fireEvent.click(await screen.findByRole("button", { name: /^上下文/ }));
  const dir = within(await screen.findByRole("complementary", { name: "上下文目录" }));
  fireEvent.click(await dir.findByRole("button", { name: file }));
  if (file.endsWith(".md")) await screen.findByRole("textbox", { name: new RegExp(file) });
  else await screen.findByText("quality: balanced");
}

/** The Markdown document itself, which is the only editable surface a .md file has. */
const document_ = () => screen.findByRole("textbox", { name: /notes\.md/ });

describe("the markdown document", () => {
  it("writes what is typed without requiring a save action", async () => {
    await boot("notes.md");
    const user = userEvent.setup();
    await user.click(await document_());
    await user.keyboard("补一句");
    await waitFor(async () => expect(await host.readFile(NOTES)).toContain("补一句"), {
      timeout: 4000,
    });
    expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
  });

  it("keeps the document's heading hierarchy and its list while it is being edited", async () => {
    await boot("decisions.md");
    const doc = within(await screen.findByRole("textbox", { name: /decisions\.md/ }));
    expect(doc.getByRole("heading", { level: 1, name: "决策" })).toBeTruthy();
    expect(doc.getAllByRole("heading", { level: 2 })).toHaveLength(2);
    // the scale hangs off real headings and lists, never off styled paragraphs
    fireEvent.click(screen.getByRole("button", { name: "notes.md" }));
    const notes = within(await document_());
    expect(notes.getByRole("heading", { level: 1, name: "登录备忘" })).toBeTruthy();
    expect(notes.getAllByRole("listitem")).toHaveLength(2);
  });

  it("keeps the yaml file on the source editor, saved on request", async () => {
    await boot("options.yaml");
    await screen.findByText("quality: balanced");
    fireEvent.click(screen.getByRole("radio", { name: "编辑" }));
    const textarea = await screen.findByRole("textbox", { name: /options\.yaml/ });
    expect((textarea as HTMLTextAreaElement).value).toContain("quality: balanced");
    fireEvent.change(textarea, { target: { value: "quality: strict\n" } });
    fireEvent.click(await screen.findByRole("button", { name: "保存" }));
    await waitFor(async () => expect(await host.readFile(OPTIONS)).toBe("quality: strict\n"));
  });
});

describe("what the screen offers", () => {
  it("flushes before window close and keeps document tools inline", async () => {
    await boot("notes.md");
    const user = userEvent.setup();
    const doc = await document_();
    await user.click(doc);
    await user.keyboard("马上写");
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    expect(closing.defaultPrevented).toBe(true);
    await waitFor(async () => expect(await host.readFile(NOTES)).toContain("马上写"));
    expect(screen.queryByRole("radio", { name: "编辑" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "历史" })).toBeNull();
    expect(screen.getByRole("button", { name: "历史" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /批注/ })).toBeTruthy();
    const saved = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(saved);
    expect(saved.defaultPrevented).toBe(false);
  });

  it("restores an annotated immutable version and reads the result back", async () => {
    await boot("notes.md");
    const ref = { kind: "context" as const, id: NOTES };
    const original = await host.readContentVersion(ref, host.state.project!.repoRoot);
    await host.captureContentVersion(ref, original.revision, host.state.project!.repoRoot);
    const quote = "备忘";
    const start = original.body.indexOf(quote);
    await host.saveAnnotation(
      {
        path: NOTES,
        quote,
        comment: "回到这一版",
        author: "human",
        taskId: null,
        anchor: makeDocumentAnchor(ref, original.revision, {
          quote,
          start,
          prefix: original.body.slice(0, start),
          suffix: original.body.slice(start + quote.length),
        }),
      },
      host.state.project!.repoRoot,
    );
    await host.writeFile(NOTES, `新增段落\n${original.body}`);
    await screen.findByText("已载入外部更新");
    const from = await host.readContentVersion(ref, host.state.project!.repoRoot);
    fireEvent.click(screen.getByRole("button", { name: /批注 · \d+/ }));
    await screen.findByText("已从原位置重定位");
    fireEvent.click(screen.getByRole("button", { name: "历史" }));
    const dialog = within(await screen.findByRole("dialog", { name: "版本历史" }));
    fireEvent.click(dialog.getByRole("button", { name: "恢复此版本" }));
    fireEvent.click(dialog.getByRole("button", { name: "确认恢复" }));
    await waitFor(async () => expect(await host.readFile(NOTES)).toBe(original.body));
    expect(
      await host.readContentVersion(ref, host.state.project!.repoRoot, original.revision),
    ).toEqual(original);
    fireEvent.click(screen.getByRole("button", { name: "历史" }));
    expect(
      await within(await screen.findByRole("dialog", { name: "版本历史" })).findByRole("button", {
        name: `版本 ${from.revision.slice(0, 8)}`,
      }),
    ).toBeTruthy();
  });

  it("keeps the current editor draft when restore is cancelled or fails", async () => {
    await boot("notes.md");
    const root = host.state.project!.repoRoot;
    const ref = { kind: "context" as const, id: NOTES };
    const original = await host.readContentVersion(ref, root);
    await host.captureContentVersion(ref, original.revision, root);
    await host.saveAnnotation({
      path: NOTES,
      quote: "备忘",
      comment: "保留旧版本",
      author: "human",
      taskId: null,
      anchor: makeDocumentAnchor(ref, original.revision, {
        quote: "备忘",
        start: original.body.indexOf("备忘"),
        prefix: "# ",
        suffix: original.body.slice(original.body.indexOf("备忘") + 2),
      }),
    });
    await host.writeFile(NOTES, `当前版本\n${original.body}`);
    await screen.findByText("已载入外部更新");
    const user = userEvent.setup();
    const editor = await document_();
    await user.click(editor);
    await user.keyboard("未保存草稿");
    fireEvent.click(screen.getByRole("button", { name: "历史" }));
    const dialog = within(await screen.findByRole("dialog", { name: "版本历史" }));
    fireEvent.click(dialog.getByRole("button", { name: "恢复此版本" }));
    fireEvent.click(dialog.getByRole("button", { name: "取消" }));
    expect(editor.textContent).toContain("未保存草稿");
    const write = host.writeFile.bind(host);
    host.writeFile = async (...args) => {
      if (args[3] !== undefined) throw new Error("HOST_RESTORE_FAILED");
      return write(...args);
    };
    fireEvent.click(dialog.getByRole("button", { name: "恢复此版本" }));
    fireEvent.click(dialog.getByRole("button", { name: "确认恢复" }));
    await dialog.findByRole("alert");
    expect(editor.textContent).toContain("未保存草稿");
    host.writeFile = write;
    fireEvent.click(await screen.findByRole("button", { name: "载入文件当前内容" }));
    await waitFor(() => expect(editor.textContent).not.toContain("未保存草稿"));
  });

  it("runs registered HTML in the preview and keeps its source read-only", async () => {
    localStorage.clear();
    host = new MockHost({ tickMs: 0, seeded: true });
    await host.writeFile(".work/pages/login.html", "<h1>登录</h1>\n");
    host.contextResources = async () => [
      {
        id: "login-page",
        title: "登录页原型",
        path: ".work/pages/login.html",
        kind: "page",
        ownerId: null,
        state: "draft",
      },
    ];
    const open = vi.fn(async () => ({
      id: "login-preview",
      url: "about:blank",
      channel: "login-channel",
      status: "ready" as const,
      source: {
        resourceId: "login-page",
        title: "登录页原型",
        path: ".work/pages/login.html",
        kind: "page",
        binding: {
          mode: "project" as const,
          service: "loopback" as const,
          repoRoot: host.state.project!.repoRoot,
          workspaceId: null,
          runId: null,
          workId: null,
          openedAt: "2026-09-12T00:00:00.000Z",
          version: {
            kind: "working-tree" as const,
            branch: "main",
            head: "1234567890",
            tree: "tree",
            state: "state",
            dirtyPaths: [],
          },
        },
      },
      permissions: {
        scripts: true as const,
        projectFiles: "entry-directory" as const,
        network: "external-subresources-blocked" as const,
        navigation: "local-or-exit" as const,
        managementBridge: "blocked" as const,
      },
    }));
    const close = vi.fn(async (id: string) => ({ id, status: "closed" as const }));
    const previewStatus = vi.fn(async (id: string) => ({
      id,
      status: "ready" as const,
      checkedAt: "2026-09-12T00:00:00.000Z",
    }));
    Object.assign(host, { openPreview: open, previewStatus, closePreview: close });
    const writes = vi.spyOn(host, "writeFile");
    render(<Workbench host={host} />);
    await screen.findByRole("complementary", { name: "项目导航" });
    fireEvent.click(sidebar().getByRole("button", { name: "Align" }));
    fireEvent.click(await screen.findByRole("button", { name: /^上下文/ }));
    const dir = within(await screen.findByRole("complementary", { name: "上下文目录" }));
    fireEvent.click(await dir.findByRole("button", { name: "登录页原型" }));
    await screen.findByRole("region", { name: "隔离页面预览" });
    expect(open).toHaveBeenCalledWith(
      { resourceId: "login-page", source: { kind: "project" } },
      host.state.project!.repoRoot,
    );
    expect(writes).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "查看源码" }));
    // Leaving the preview closes it on the Host, switches views and reads the file: on a loaded
    // CI runner that chain can exceed the default 1 s lookup.
    await screen.findByText("<h1>登录</h1>", undefined, { timeout: 5_000 });
    expect(screen.queryByRole("radio", { name: "编辑" })).toBeNull();
    // Only the left context directory filter input exists; source viewer itself is read-only.
    expect(
      screen
        .queryAllByRole("textbox")
        .filter((el) => !el.closest('[aria-label="上下文目录"], [aria-label="对话入口"]')),
    ).toHaveLength(0);
  });
});

describe("document save reconciliation", () => {
  it("keeps a root-bound draft through reconnect and a delayed same-path save", async () => {
    let connection!: (state: HostConnectionState) => void;
    await boot("notes.md", (prepared) =>
      Object.assign(prepared, {
        onConnectionChange: (listener: typeof connection) => (
          (connection = listener),
          () => undefined
        ),
        connectionState: async () => state("ready", 1, prepared.state.project!.repoRoot),
      }),
    );
    const user = userEvent.setup();
    const originalProject = { ...host.state.project! };
    const original = await host.readFile(NOTES);
    let alphaDisk = original;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const writeRoots: (string | undefined)[] = [];
    const readRoots: (string | undefined)[] = [];
    const read = host.readFile.bind(host);
    vi.spyOn(host, "writeFile").mockImplementation(async (_path, text, root) => {
      writeRoots.push(root);
      await gate;
      alphaDisk = text;
    });
    vi.spyOn(host, "readFile").mockImplementation((path, root) => {
      readRoots.push(root);
      return root === originalProject.repoRoot ? Promise.resolve(alphaDisk) : read(path, root);
    });
    const doc = await document_();
    await user.click(doc);
    await user.keyboard("KEPTDRAFT");
    act(() => {
      connection(state("disconnected", 1, originalProject.repoRoot));
      for (const status of ["connecting", "ready"] as const)
        connection(state(status, 2, originalProject.repoRoot));
    });
    host.state.project = { ...originalProject, repoRoot: originalProject.repoRoot + "-other" };
    host.state.files.set(NOTES, "# Other project\n\nOTHER\n");
    host.bus.emit("project");
    host.bus.emit("files");
    await waitFor(() => expect(writeRoots).toEqual([originalProject.repoRoot]));
    expect(host.state.files.get(NOTES)).toBe("# Other project\n\nOTHER\n");
    release();
    await waitFor(() => expect(readRoots).toContain(originalProject.repoRoot));
    host.state.project = originalProject;
    host.state.files.set(NOTES, alphaDisk);
    host.bus.emit("project");
    host.bus.emit("files");
    // the recent list still holds the other repository for a moment; the current project comes first
    await user.click(sidebar().getAllByRole("button", { name: "Align" })[0]!);
    await user.click(await screen.findByRole("button", { name: /^上下文/ }));
    await user.click(await screen.findByRole("button", { name: "notes.md" }));
    await waitFor(async () => expect((await document_()).textContent).toContain("KEPTDRAFT"));
  });

  it("keeps newer edits through old receipts and pauses on a genuine external change", async () => {
    await boot("notes.md");
    const user = userEvent.setup();
    const doc = await document_();
    const write = host.writeFile.bind(host);
    const pending: { text: string; finish: () => Promise<void> }[] = [];
    vi.spyOn(host, "writeFile").mockImplementation(
      (path, text) =>
        new Promise<void>((resolve) => {
          pending.push({
            text,
            finish: async () => {
              await write(path, text);
              resolve();
            },
          });
        }),
    );
    await user.click(doc);
    await user.keyboard("FIRST");
    await waitFor(() => expect(pending).toHaveLength(1), { timeout: 3000 });
    await user.keyboard("SECOND");
    expect(doc.textContent).toContain("FIRSTSECOND");
    await pending[0]!.finish();
    await waitFor(() => expect(pending).toHaveLength(2), { timeout: 3000 });
    expect(doc.textContent).toContain("FIRSTSECOND");
    await pending[1]!.finish();
    await waitFor(async () => expect(await host.readFile(NOTES)).toBe(pending[1]!.text));
    await write(NOTES, pending[0]!.text); // a real restore to a former self-written value
    await screen.findByText("已载入外部更新");
    await waitFor(() => expect(doc.textContent).not.toContain("SECOND"));
    await user.click(doc);
    await user.keyboard("LOCAL");
    expect(doc.textContent).toContain("LOCAL");
    await write(NOTES, "# 外部版本\n\nEXTERNAL\n");
    await screen.findByRole("button", { name: "保存本地版本" });
    expect(doc.textContent).toContain("LOCAL");
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(pending).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "保存本地版本" }));
    await waitFor(() => expect(pending).toHaveLength(3));
    await pending[2]!.finish();
    await waitFor(async () => expect(await host.readFile(NOTES)).toContain("LOCAL"));
  });

  it("does not replay a failed obsolete write after loading external contents and leaving", async () => {
    await boot("notes.md");
    const user = userEvent.setup();
    const doc = await document_();
    const write = host.writeFile.bind(host);
    let rejectWrite: ((reason: Error) => void) | undefined;
    const writes = vi.spyOn(host, "writeFile").mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectWrite = reject;
        }),
    );
    await user.click(doc);
    await user.keyboard("LOCAL");
    fireEvent.keyDown(doc, { key: "s", metaKey: true });
    await waitFor(() => expect(writes).toHaveBeenCalledTimes(1));
    const external = "# 外部版本\n\nEXTERNAL\n";
    await write(NOTES, external);
    await user.click(await screen.findByRole("button", { name: "载入文件当前内容" }));
    rejectWrite!(new Error("旧保存失败"));
    await waitFor(() => expect(doc.textContent).toContain("EXTERNAL"));
    expect(doc.textContent).not.toContain("LOCAL");
    await user.click(screen.getByRole("button", { name: "decisions.md" }));
    await screen.findByRole("textbox", { name: /decisions\.md/ });
    expect(writes).toHaveBeenCalledTimes(1);
    expect(await host.readFile(NOTES)).toBe(external);
  });

  it("retains a failed write and retries the complete current draft", async () => {
    await boot("notes.md");
    const user = userEvent.setup();
    const doc = await document_();
    const before = await host.readFile(NOTES);
    const write = host.writeFile.bind(host);
    let attempts = 0;
    vi.spyOn(host, "writeFile").mockImplementation(async (path, value) => {
      if (++attempts === 1) throw new Error("暂不可写");
      await write(path, value);
    });
    await user.click(doc);
    await user.keyboard("RETRY");
    fireEvent.keyDown(doc, { key: "s", metaKey: true });
    await screen.findByText(/草稿仍保留/);
    expect(await host.readFile(NOTES)).toBe(before);
    expect(doc.textContent).toContain("RETRY");
    fireEvent.keyDown(doc, { key: "s", metaKey: true });
    await waitFor(async () => expect(await host.readFile(NOTES)).toContain("RETRY"));
  });
});
