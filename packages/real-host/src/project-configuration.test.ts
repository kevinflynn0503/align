import { parse, stringify } from "yaml";
import { RealHost } from "./platform/real-host.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { type Bench, makeBench, openHost } from "./coordination/engine/host.fixture.js";

let bench: Bench;
beforeEach(() => (bench = makeBench()));
afterEach(() => bench.dispose());

it("persists ordered project navigation with CAS and reads the existing definition as its source", async () => {
  const host = await openHost(bench);
  const initial = await host.projectConfiguration(bench.repo);
  expect(initial.definition).toMatchObject({
    path: ".work/definition.yaml",
    scenario: "product-development",
  });
  expect(initial.definition.typeIds).toContain("feature");
  expect(initial.definition.views.find((view) => view.id === "requirements")).toMatchObject({
    source: "nodes",
    sidebarNavigationId: "requirements",
  });
  const items = [...initial.navigation.items].reverse().map((item) => ({
    ...item,
    visible: item.id !== "feedback",
  }));
  const saved = await host.saveProjectNavigation(
    { expectedRevision: initial.navigation.revision, items },
    bench.repo,
  );
  expect(saved.navigation.items.map((item) => item.id)).toEqual(items.map((item) => item.id));
  expect(saved.navigation.items.find((item) => item.id === "feedback")?.visible).toBe(false);
  await expect(
    host.saveProjectNavigation(
      { expectedRevision: initial.navigation.revision, items: initial.navigation.items },
      bench.repo,
    ),
  ).rejects.toThrow("PROJECT_NAVIGATION_CONFLICT");
  expect(await readFile(join(bench.repo, ".work", "project.yaml"), "utf8")).toContain(
    "navigation:",
  );

  await host.close(0);
  const reopened = await openHost(bench, []);
  expect((await reopened.projectConfiguration(bench.repo)).navigation).toEqual(saved.navigation);
  expect(() => reopened.projectConfiguration(join(bench.dir, "other"))).toThrow();
});

it("rejects explicit template mismatches on pending, cached and reopened projects without changing files", async () => {
  const host = new RealHost({ stateDir: bench.stateDir });
  bench.hosts.push(host);
  const outcomes = await Promise.allSettled([
    host.openProject(bench.repo, { templateId: "research" }),
    host.openProject(bench.repo, { templateId: "work-default" }),
  ]);
  expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(outcomes.find((result) => result.status === "rejected")).toMatchObject({
    reason: expect.objectContaining({
      message: expect.stringContaining("PROJECT_TEMPLATE_MISMATCH"),
    }),
  });
  const actual = (await host.projectConfiguration(bench.repo)).template!;
  const other = actual.id === "research" ? "work-default" : "research";
  const readIndexes = () =>
    Promise.all(
      ["project.yaml", "definition.yaml", "nodes.yaml", "context.yaml"].map((name) =>
        readFile(join(bench.repo, ".work", name), "utf8"),
      ),
    );
  const before = await readIndexes();
  await host.openProject(bench.repo, { templateId: actual.id });
  await expect(host.openProject(bench.repo, { templateId: other })).rejects.toThrow(
    "PROJECT_TEMPLATE_MISMATCH",
  );
  await host.openProject(bench.repo);
  await host.close(0);
  const reopened = new RealHost({ stateDir: bench.stateDir });
  bench.hosts.push(reopened);
  await expect(reopened.openProject(bench.repo, { templateId: other })).rejects.toThrow(
    "PROJECT_TEMPLATE_MISMATCH",
  );
  await reopened.openProject(bench.repo);
  expect(await readIndexes()).toEqual(before);
  const config = parse(before[0]!);
  delete config.template;
  await writeFile(join(bench.repo, ".work/project.yaml"), stringify(config));
  const legacy = await readIndexes();
  await expect(reopened.openProject(bench.repo, { templateId: actual.id })).rejects.toThrow(
    "PROJECT_TEMPLATE_MISMATCH",
  );
  await reopened.openProject(bench.repo);
  expect((await reopened.projectConfiguration(bench.repo)).template).toBeUndefined();
  expect(await readIndexes()).toEqual(legacy);
});
