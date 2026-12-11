import { MockHost } from "@align/mock";
import { render, screen } from "@testing-library/react";
import { createElement, StrictMode } from "react";
import { expect, it, vi } from "vitest";

import { createHttpHost } from "../../dev/http-host.js";
import { Workbench } from "../index.js";

it("mounts the HTTP Host twice without calling desktop-only capabilities or leaking streams", async () => {
  const backend = new MockHost({ seeded: true, tickMs: 0 });
  const methods: string[] = [];
  const subscriptions: AbortSignal[] = [];
  const api = backend as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fixture");
    if (url.endsWith("/changes")) {
      const signal = init!.signal!;
      subscriptions.push(signal);
      return new Response(
        new ReadableStream({
          start(controller) {
            signal.addEventListener("abort", () => controller.close(), { once: true });
          },
        }),
      );
    }
    const call = JSON.parse(String(init?.body)) as { method: string; args: unknown[] };
    const fn = api[call.method];
    if (!fn) throw new Error(`unexpected method: ${call.method}`);
    methods.push(call.method);
    return new Response(JSON.stringify({ result: await fn.apply(backend, call.args) }));
  });
  const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const host = createHttpHost("http://127.0.0.1", "fixture");
  const view = render(createElement(StrictMode, null, createElement(Workbench, { host })));
  await screen.findAllByText("加短信验证码");
  expect(methods).not.toEqual(expect.arrayContaining(["onConnectionChange", "connectionState"]));
  view.unmount();
  expect(subscriptions.length > 0 && subscriptions.every((signal) => signal.aborted)).toBe(true);
  expect(errors).not.toHaveBeenCalled();
  backend.dispose();
  vi.unstubAllGlobals();
});
