import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Workbench } from "../../index.js";

let host: MockHost;
afterEach(() => host?.dispose());

it("adopts a reviewed version and opens it after the source document changes", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  await host.saveArea({
    id: "versioned-work",
    title: "版本工作",
    parentId: "auth",
    owner: null,
    paths: [],
    summary: "",
    docs: ["source.md", "support.md"],
  });
  await host.writeFile("source.md", "body");
  await host.writeFile("support.md", "最初的设计依据");
  render(<Workbench host={host} />);
  fireEvent.click(await screen.findByText("版本工作"));
  fireEvent.click(await screen.findByRole("button", { name: "选择「support.md」的版本" }));
  const dialog = within(await screen.findByRole("dialog", { name: "support.md" }));
  await dialog.findByText("最初的设计依据");
  fireEvent.click(dialog.getByRole("button", { name: "采用这一版本" }));
  const root = (await host.project())!.repoRoot;
  await waitFor(async () =>
    expect((await host.workMaterials("versioned-work", root)).adoptions).toHaveLength(1),
  );
  await host.writeFile("support.md", "后来的设计修改");
  fireEvent.click(await screen.findByRole("button", { name: "support.md 已采用" }));
  const historical = within(await screen.findByRole("dialog", { name: "support.md" }));
  await historical.findByText("最初的设计依据");
  expect(historical.queryByText("后来的设计修改")).toBeNull();
  fireEvent.click(historical.getByRole("button", { name: "当前内容" }));
  await historical.findByText("后来的设计修改");
  expect((await host.workMaterials("versioned-work", root)).adoptions).toHaveLength(1);
});

it("shows an adopted note on a task even though it is not a registered document", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const task = await host.createTask({ title: "使用笔记的任务", areaId: "auth" });
  await host.writeProjectContent(".work/notes/input.md", "# 独立笔记\n\n记录的依据", root, null);
  const ref = { kind: "note" as const, id: "input" };
  const version = await host.readContentVersion(ref, root);
  await host.captureContentVersion(ref, version.revision, root);
  await host.adoptContentVersion(
    {
      workId: task.id,
      ref,
      revision: version.revision,
      requestId: "adopt-note",
      expectedWorkRevision: (await host.workMaterials(task.id, root)).revision,
    },
    root,
  );
  render(<Workbench host={host} />);
  fireEvent.click(await screen.findByText(task.title));
  fireEvent.click(await screen.findByRole("button", { name: "独立笔记 已采用" }));
  const dialog = within(await screen.findByRole("dialog", { name: "独立笔记" }));
  await dialog.findByText("记录的依据");
});
