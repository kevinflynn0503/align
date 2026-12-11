import { afterEach, expect, it } from "vitest";
import { effectiveAssignment } from "@align/contracts";
import { MockHost } from "./mock.js";
let host: MockHost;
afterEach(() => host?.dispose());
it("uses the same typed record assignment and inheritance as the file Host without guessing an Agent from a name", async () => {
  host = new MockHost({ seeded: true, tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const person = await host.createProjectPerson({ name: "Local reviewer", description: "" }, root);
  const row = await host.saveRow("requirements", {
    values: { title: "Shared owner", area: "auth", assignee: `person:${person.id}` },
  });
  const area = (await host.areas()).find((a) => a.id === row.id)!;
  expect(area.owner).toEqual({ kind: "person", id: person.id });
  const task = await host.rowToTask("requirements", row.id);
  expect(task.assignee).toBeNull();
  expect(effectiveAssignment(task, await host.areas())).toEqual(area.owner);
  await host.saveArea({ ...area, owner: { kind: "agent", id: "bob" }, ownerLabel: "Bob" });
  expect(
    (await host.tables()).find((t) => t.id === "requirements")!.rows.find((r) => r.id === row.id)!
      .values.assignee,
  ).toBe("agent:bob");
  await host.saveRow("requirements", { id: row.id, values: { assignee: "Ada" } });
  expect((await host.areas()).find((a) => a.id === row.id)).toMatchObject({
    owner: null,
    ownerLabel: "Ada",
  });
  const plain = await host.saveRow("requirements", {
    values: { title: "Name is not identity", area: "align", assignee: "Ada" },
  });
  const plainTask = await host.rowToTask("requirements", plain.id);
  expect(plainTask.assignee).toBeNull();
  expect(effectiveAssignment(plainTask, await host.areas())).toBeNull();
});
