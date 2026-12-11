import { expect, it, vi } from "vitest";

import { createRegistry } from "./index.js";
import type { CommandContext, HostCallbacks } from "../registry.js";

const entry = { id: "e1", path: "a.md", status: "draft" };
const ctx = (host: Partial<HostCallbacks>) =>
  ({
    runId: "r",
    agentId: "ada",
    taskId: "t1",
    agentName: "Ada",
    language: "zh",
    project: null,
    deps: { host: { tasks: async () => [{ id: "t1", areaId: "auth" }], ...host } },
  }) as unknown as CommandContext;
const run = (name: string, c: CommandContext, args: Record<string, unknown>) =>
  createRegistry()
    .commands.find((cmd) => cmd.descriptor.name === name)!
    .handler(c, args);

it("lets any run register a draft under its own node, or adopt a document directly", async () => {
  const registerContext = vi.fn(async () => entry);
  const c = ctx({ registerContext } as never);
  await run("context.register", c, { path: "a.md", title: "A" });
  expect(registerContext).toHaveBeenCalledWith(
    expect.objectContaining({ status: "draft", owner: "auth" }),
  );
  await run("context.register", c, { path: "a.md", title: "A", status: "adopted" });
  expect(registerContext).toHaveBeenLastCalledWith(expect.objectContaining({ status: "adopted" }));
});

it("shows unresolved annotations on owned documents in brief.get", async () => {
  const c = ctx({
    understanding: async () => ({}),
    annotationsOwnedBy: async () => [
      { id: "1", path: "a.md", quote: "q", comment: "open", author: "me", taskId: null },
      { id: "2", path: "a.md", quote: "q", comment: "done", author: "me", taskId: "t9" },
    ],
  } as never);
  const result = (await run("brief.get", c, {})) as { annotations: { comment: string }[] };
  expect(result.annotations.map((a) => a.comment)).toEqual(["open"]);
});
