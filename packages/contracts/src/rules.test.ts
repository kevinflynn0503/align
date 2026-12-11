import { describe, expect, it } from "vitest";

import type { Agent, Area, Task } from "./objects.js";
import { areaChain, contextFilesFor, effectiveAssignment } from "./rules.js";

const areas: Area[] = [
  {
    id: "auth",
    title: "Auth",
    parentId: null,
    owner: { kind: "agent", id: "ada" },
    paths: [],
    dir: "auth",
    summary: "",
    docs: [],
  },
  {
    id: "captcha",
    title: "Captcha",
    parentId: "auth",
    owner: null,
    paths: [],
    dir: "auth/captcha",
    summary: "",
    docs: [],
  },
  {
    id: "shell",
    title: "Shell",
    parentId: null,
    owner: null,
    paths: [],
    dir: "shell",
    summary: "",
    docs: [],
  },
];

const agent = (id: string, archived: boolean): Pick<Agent, "id" | "archived"> => ({ id, archived });

const task = (over: Partial<Task>): Task => ({
  id: "t",
  title: "t",
  areaId: "captcha",
  parentId: null,
  status: "todo",
  assignee: null,
  acceptance: "",
  createdAt: "",
  updatedAt: "",
  ...over,
});

describe("effectiveAssignment", () => {
  it("prefers an explicit assignee", () => {
    expect(effectiveAssignment(task({ assignee: { kind: "agent", id: "bob" } }), areas)).toEqual({
      kind: "agent",
      id: "bob",
    });
  });
  it("inherits the nearest ancestor owner", () => {
    expect(effectiveAssignment(task({}), areas)).toEqual({ kind: "agent", id: "ada" });
  });
  it("returns null when no ancestor has an owner", () => {
    expect(effectiveAssignment(task({ areaId: "shell" }), areas)).toBeNull();
  });
  it("hands the work to the nearest live ancestor owner when the assignee is archived", () => {
    const roster = [agent("bob", true), agent("ada", false)];
    expect(
      effectiveAssignment(task({ assignee: { kind: "agent", id: "bob" } }), areas, roster),
    ).toEqual({ kind: "agent", id: "ada" });
  });
  it("returns null when the only owner in the chain is archived", () => {
    const roster = [agent("ada", true)];
    expect(effectiveAssignment(task({}), areas, roster)).toBeNull();
  });
});

describe("areaChain / contextFilesFor", () => {
  it("walks root first", () => {
    expect(areaChain(areas, "captcha").map((a) => a.id)).toEqual(["auth", "captcha"]);
  });
  it("does not infer context files from an informational directory", () => {
    expect(contextFilesFor(areas, "captcha")).toEqual([]);
  });
  it("reads registered documents root first", () => {
    const withDocs = areas.map((a) =>
      a.id === "auth"
        ? { ...a, docs: ["docs/auth-spec.md"] }
        : a.id === "captcha"
          ? { ...a, docs: ["docs/captcha-rate-limit.md"] }
          : a,
    );
    expect(contextFilesFor(withDocs, "captcha")).toEqual([
      "docs/auth-spec.md",
      "docs/captcha-rate-limit.md",
    ]);
  });
  it("keeps only the deepest position of a document registered twice", () => {
    const withDocs = areas.map((a) =>
      a.parentId === null && a.id === "auth"
        ? { ...a, docs: ["docs/shared.md", "docs/auth-spec.md"] }
        : a.id === "captcha"
          ? { ...a, docs: ["docs/shared.md"] }
          : a,
    );
    expect(contextFilesFor(withDocs, "captcha")).toEqual(["docs/auth-spec.md", "docs/shared.md"]);
  });
});
