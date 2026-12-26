import { expect, it } from "vitest";

import { importChunk } from "./lazy-chunk.js";

const missing = () =>
  Promise.reject(Object.assign(new Error("Cannot find module"), { code: "ERR_MODULE_NOT_FOUND" }));

it("turns a chunk removed by an update into an explanation and leaves other failures alone", async () => {
  const en = await importChunk(missing, "en").catch((error: Error) => error);
  expect(en).toBeInstanceOf(Error);
  expect((en as Error).cause).toMatchObject({ code: "ERR_MODULE_NOT_FOUND" });
  expect((en as Error).message).not.toBe(
    (await importChunk(missing, "zh").catch((e) => e)).message,
  );
  const other = new Error("syntax");
  await expect(importChunk(() => Promise.reject(other))).rejects.toBe(other);
  await expect(importChunk(async () => 1)).resolves.toBe(1);
});
