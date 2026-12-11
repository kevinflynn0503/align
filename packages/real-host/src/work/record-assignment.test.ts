import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ada, makeBench, openHost, type Bench } from "../coordination/engine/host.fixture.js";
import { effectiveAssignment } from "@align/contracts";
let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());
it("edits one canonical assignment through either the record table or work detail and lets its task inherit that identity", async () => {
  const host = await openHost(bench, [ada, { ...ada, id: "bob", name: "Bob" }]);
  const person = await host.createProjectPerson(
    { name: "Local reviewer", description: "" },
    bench.repo,
  );
  const row = await host.saveRow("requirements", {
    values: { title: "Shared owner", area: "core", assignee: `person:${person.id}` },
  });
  let area = (await host.areas()).find((a) => a.id === row.id)!;
  expect(area.owner).toEqual({ kind: "person", id: person.id });
  const task = await host.rowToTask("requirements", row.id);
  expect(task.assignee).toBeNull();
  expect(effectiveAssignment(task, await host.areas())).toEqual(area.owner);
  const edited = await host.saveArea({
    ...area,
    owner: { kind: "agent", id: "bob" },
    ownerLabel: "Bob",
  });
  expect(
    (await host.tables()).find((t) => t.id === "requirements")!.rows.find((r) => r.id === row.id)!
      .values.assignee,
  ).toBe("agent:bob");
  await host.saveRow("requirements", { id: row.id, values: { assignee: `person:${person.id}` } });
  area = (await host.areas()).find((a) => a.id === row.id)!;
  expect(area.owner).not.toEqual(edited.owner);
  expect(
    effectiveAssignment(
      (await host.tasks()).find((t) => t.id === task.id)!,
      await host.areas(),
    ),
  ).toEqual(area.owner);
  await expect(
    host.saveRow("requirements", { id: row.id, values: { assignee: "squad:missing" } }),
  ).rejects.toThrow();
  expect((await host.areas()).find((a) => a.id === row.id)!.owner).toEqual(area.owner);
  await host.saveRow("requirements", {
    id: row.id,
    values: { assignee: "Unlinked historical label" },
  });
  expect((await host.areas()).find((a) => a.id === row.id)).toMatchObject({
    owner: null,
    ownerLabel: "Unlinked historical label",
  });
  await host.saveRow("requirements", { id: row.id, values: { assignee: "" } });
  const path = join(bench.repo, ".work/nodes.yaml");
  expect(
    parse(await readFile(path, "utf8")).nodes.find((node: { id: string }) => node.id === row.id)
      .assignment,
  ).toBeNull();
});
