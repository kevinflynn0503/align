import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("the mock Host carries the current built-in skills", () => {
  execFileSync(
    process.execPath,
    [new URL("./gen-mock-builtin-skills.mjs", import.meta.url).pathname, "--check"],
    {
      stdio: "pipe",
    },
  );
});
