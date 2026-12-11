import { expect, it } from "vitest";

import { oneLine, redact } from "./redact.js";

it("removes what looks like a credential and keeps the sentence around it", () => {
  const text =
    "deploy with token ghp_abcdefghijklmnopqrstuvwx and password: hunter2hunter2, key sk-abcdefghijklmnop1234, Bearer abcdefghijklmnop1234 then ship";
  const out = redact(text);
  for (const secret of ["ghp_abcdef", "hunter2", "sk-abcdef", "abcdefghijklmnop1234"])
    expect(out).not.toContain(secret);
  expect(out).toContain("deploy with");
  expect(out).toContain("then ship");
});

it("flattens a line and cuts it at the limit", () => {
  const out = oneLine(`first\n\n   second ${"x ".repeat(200)}`, 40);
  expect(out).not.toContain("\n");
  expect(out.length).toBeLessThanOrEqual(40);
});
