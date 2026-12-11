import type { AgentInput } from "@align/contracts";
import { hostText } from "@align/contracts";
import { afterEach, beforeEach, expect, it } from "vitest";

import { HANG_MARKER } from "../../daemon/fake-daemon.fixture.js";
import { type Bench, makeBench, openHost, runOf, waitFor } from "./host.fixture.js";

const cc: AgentInput = {
  id: "cc",
  name: "CC",
  provider: "claude-code",
  model: "",
  instructions: "",
  isolation: "shared",
};

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
  process.env.ALIGN_FAKE_DAEMON_CANNED = "claude";
});
afterEach(async () => {
  delete process.env.ALIGN_FAKE_DAEMON_CANNED;
  await bench.dispose();
});

it("tells the person which follow-ups a stopped Run never delivered", async () => {
  const host = await openHost(bench, [cc]);
  const run = await host.say({ agentId: "cc" }, `chat ${HANG_MARKER}`);
  await waitFor(async () => (await runOf(host, run.id))?.outcome === "running");
  // A message that changes the turn's settings waits for the next turn.
  await host.say({ runId: run.id }, "second thought", { effort: "high" });
  await host.stopRun(run.id);
  const events: { kind: string; text?: string }[] = [];
  for await (const event of host.runStream(run.id)) events.push(event);
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: "progress",
      text: hostText("zh").events.undelivered(["second thought"]),
    }),
  );
  await host.close();
});
