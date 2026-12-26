import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

import { type Bench, makeBench, openHost, runOf, waitFor } from "./host.fixture.js";

// Split so no complete credential sits in the source.
const openai = ["sk-", "proj-", "abc123def456ghi789jkl012mno345"].join("");
const anthropic = ["sk-", "ant-", "api03-abcdefghijklmnopqrstuvwxyz"].join("");
const github = ["ghp_", "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij"].join("");
const dbPassword = "s3cretDbPass";
const dump = [
  `OPENAI_API_KEY=${openai}`,
  `DATABASE_URL=postgres://u:${dbPassword}@h/db`,
  `GITHUB_TOKEN=${github}`,
  `ANTHROPIC_API_KEY=${anthropic}`,
  "PORT=3000",
].join("\n");
const secrets = [openai, anthropic, github, dbPassword];

let bench: Bench;
beforeEach(() => {
  bench = makeBench();
});
afterEach(() => bench.dispose());

test("a streamed .env dump is masked in the stored timeline and the run summary", async () => {
  const codex = join(bench.dir, "bin", "codex");
  writeFileSync(
    codex,
    `#!/usr/bin/env node
// ALIGN_FAKE: a fixture the fake Multica daemon may run
const fs = require("node:fs");
if (process.argv.includes("--version")) { console.log("codex-cli 0.153.4"); process.exit(0); }
fs.readFileSync(0, "utf8");
const dump = ${JSON.stringify(dump)};
const out = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
out({ type: "thread.started", thread_id: "t-env" });
out({ type: "item.completed", item: { type: "command_execution", id: "cmd-env", command: ${JSON.stringify(`GITHUB_TOKEN=${github} cat .env`)}, aggregated_output: dump } });
out({ type: "item.completed", item: { type: "agent_message", text: "Found in .env:\\n" + dump } });
out({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
`,
  );
  chmodSync(codex, 0o755);
  const host = await openHost(bench);
  const task = await host.createTask({ title: "Read the env", areaId: "core" });
  const run = await host.dispatch(task.id);
  await waitFor(async () => (await runOf(host, run.id))?.outcome === "done");

  const timeline = await host.taskTimeline(task.id);
  const stored = JSON.stringify(timeline) + ((await runOf(host, run.id))?.summary ?? "");
  for (const secret of secrets) expect(stored).not.toContain(secret);

  const tool = timeline.find((e) => e.kind === "tool" && e.status !== "running");
  expect(tool).toMatchObject({ kind: "tool", id: "cmd-env", name: "shell", status: "ok" });
  const output = tool?.kind === "tool" ? (tool.output ?? "") : "";
  expect(output).toContain("OPENAI_API_KEY=[REDACTED API KEY]");
  expect(output).toContain("GITHUB_TOKEN=[REDACTED GITHUB TOKEN]");
  expect(output).toContain("DATABASE_URL=[REDACTED CREDENTIAL]");
  expect(output).toContain("PORT=3000");
  expect(JSON.stringify(tool?.kind === "tool" && tool.input)).toContain("cat .env");

  const reply = timeline.find((e) => e.kind === "message" && e.role === "agent");
  expect(reply?.kind === "message" && reply.text).toContain("Found in .env:");
  expect((await runOf(host, run.id))?.summary).toContain("ANTHROPIC_API_KEY=[REDACTED API KEY]");
});
