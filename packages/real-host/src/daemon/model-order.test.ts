import { expect, test } from "vitest";

import { newestFirst } from "./runtime.js";

test("models are listed newest first, unversioned ones last", () => {
  const ids = [
    "gpt-5.6-sol",
    "codex-auto-review",
    "gpt-5.5-openai-compact",
    "gpt-6-astra",
    "gpt-6.1-sol",
    "gpt-6.2-astra",
    "gpt-6.2-sol",
  ];
  expect(newestFirst(ids.map((id) => ({ id }))).map((m) => m.id)).toEqual([
    "gpt-6.2-astra",
    "gpt-6.2-sol",
    "gpt-6.1-sol",
    "gpt-6-astra",
    "gpt-5.6-sol",
    "gpt-5.5-openai-compact",
    "codex-auto-review",
  ]);
});
