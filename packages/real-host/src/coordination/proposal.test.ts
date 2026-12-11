import { hostText } from "@align/contracts";
import { expect, it } from "vitest";

import { ProposalRejected, proposalItem } from "./proposal.js";

const run = { id: "run-1", agentId: "lead" };
const propose = (areas: unknown[], tasks: unknown[]) =>
  proposalItem(
    run,
    { areas, tasks },
    { intent: "project_plan", owners: [{ id: "core", parentId: "root", paths: [] }] },
    hostText("en"),
    "en",
  );

it("refuses to propose a node that already exists, since accepting would drop its owner", () => {
  expect(() => propose([{ id: "core", title: "Core again" }], [])).toThrow(ProposalRejected);
  const item = propose(
    [{ id: "api", title: "API" }],
    [
      {
        id: "ep",
        title: "Add endpoint",
        areaId: "api",
        acceptance: "GET /x returns 200 in a test",
      },
      { id: "doc", title: "Document", areaId: "core", acceptance: "README lists the endpoint" },
    ],
  );
  expect(item.proposal.areas.map((area) => area.id)).toEqual(["api"]);
  expect(item.proposal.tasks[1]).toMatchObject({ areaId: "core" });
});

it("accepts a large proposal with long chains but still rejects a dependency cycle", () => {
  const tasks = Array.from({ length: 50 }, (_, n) => ({
    id: `t${n}`,
    title: `Task ${n}`,
    areaId: "core",
    acceptance: "ok",
    ...(n > 0 ? { dependsOn: [`t${n - 1}`] } : {}),
  }));
  expect(propose([], tasks).proposal.tasks).toHaveLength(50);
  const looped = tasks.map((t) => (t.id === "t0" ? { ...t, dependsOn: ["t49"] } : t));
  expect(() => propose([], looped)).toThrow(/cycle/);
});
