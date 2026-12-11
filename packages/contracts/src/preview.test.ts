import { describe, expect, it } from "vitest";

import { isPreviewMessage } from "./preview.js";

describe("preview messages", () => {
  it("accepts only the bounded payload of a known message type", () => {
    const base = { scope: "align-preview", channel: "one" };
    expect(isPreviewMessage({ ...base, type: "ready" }, "one")).toBe(true);
    expect(isPreviewMessage({ ...base, type: "navigate", path: "/next.html" }, "one")).toBe(true);
    expect(isPreviewMessage({ ...base, type: "external", url: "https://example.com" }, "one")).toBe(
      true,
    );
    expect(isPreviewMessage({ ...base, type: "error", message: "boom" }, "one")).toBe(true);
    expect(isPreviewMessage({ ...base, type: "external", url: {} }, "one")).toBe(false);
    expect(isPreviewMessage({ ...base, type: "ready", extra: true }, "one")).toBe(false);
    expect(isPreviewMessage({ ...base, type: "error", message: "x".repeat(4097) }, "one")).toBe(
      false,
    );
    expect(isPreviewMessage({ ...base, type: "ready" }, "other")).toBe(false);
  });
});
