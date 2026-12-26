import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { makeBench } from "../coordination/engine/host.fixture.js";
import { RealHost } from "./real-host.js";

const bench = makeBench();
afterEach(() => bench.dispose());

it("creates a project in the requested language and keeps it on a later open", async () => {
  const open = async (language: "zh" | "en") => {
    const host = new RealHost({ stateDir: bench.stateDir, mcpShimPath: join(bench.dir, "s.js") });
    bench.hosts.push(host);
    const { language: kept } = await host.openProject(bench.repo, { language });
    await host.close();
    return kept;
  };
  expect(await open("en")).toBe("en");
  expect(await open("zh")).toBe("en");
});
