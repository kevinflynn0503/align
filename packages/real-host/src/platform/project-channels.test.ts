import { afterEach, beforeEach, expect, it } from "vitest";

import { type Bench, core, makeBench } from "../coordination/engine/host.fixture.js";
import { WorkflowFiles } from "../work/workflow.js";
import { RealHost } from "./real-host.js";

/* The sidebar keeps several projects expanded: it reads a project's channels without opening it. */

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

it("lists a project's channels without opening the project", async () => {
  const files = await WorkflowFiles.init(bench.repo);
  await files.saveArea(core({ owner: null }));
  const host = new RealHost({ stateDir: bench.stateDir });
  bench.hosts.push(host);

  const channels = await host.projectChannels(bench.repo);

  expect(channels.map((c) => c.title)).toContain("核心");
  expect(host.core.openProjects).toHaveLength(0);
});
