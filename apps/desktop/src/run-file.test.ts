import { join } from "node:path";
import { expect, it } from "vitest";

import { runFilePath } from "./main/run-file.js";

it("reveals only the files a Run keeps under the state directory", () => {
  const state = "/tmp/align-state";
  const kept = join(state, "projects/abc/runs/r1/files/report.txt");
  expect(runFilePath(state, kept)).toBe(kept);
  expect(runFilePath(state, join(state, "projects/abc/runs/r1/attachments/a.png"))).not.toBeNull();
  for (const other of [
    join(state, "projects/abc/runs/r1/receipt.json"),
    join(state, "projects/abc/runs/r1/files/../../../../../etc/passwd"),
    "/etc/passwd",
    42,
  ])
    expect(runFilePath(state, other)).toBeNull();
});
