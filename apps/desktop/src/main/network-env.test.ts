import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  session: { defaultSession: { resolveProxy: vi.fn(async () => "PROXY 127.0.0.1:7897; DIRECT") } },
}));

import { networkEnvironment, proxyUrlFromPac } from "./network-env.js";

describe("network environment for the Host", () => {
  it("reads the system proxy the way Chromium resolves it", () => {
    expect(proxyUrlFromPac("PROXY 127.0.0.1:7897; DIRECT")).toBe("http://127.0.0.1:7897");
    expect(proxyUrlFromPac("SOCKS5 127.0.0.1:7898")).toBe("socks5h://127.0.0.1:7898");
    expect(proxyUrlFromPac("DIRECT")).toBeNull();
  });

  it("hands the system proxy to CLIs only when the environment names none", async () => {
    const added = await networkEnvironment({});
    expect(added.HTTPS_PROXY).toBe("http://127.0.0.1:7897");
    expect(added.NO_PROXY).toContain("localhost");
    expect(await networkEnvironment({ https_proxy: "http://corp:3128" })).toEqual({});
  });
});
