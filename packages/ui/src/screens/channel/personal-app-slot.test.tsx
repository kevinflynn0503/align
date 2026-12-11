import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";

import { StoreProvider } from "../../store.js";
import { ChannelScreen } from "./index.js";

let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
});

test("a pinned personal app opens as the channel's content, backed by the Host bridge", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <ChannelScreen channelId="auth" />
      </StoreProvider>
    </MantineProvider>,
  );

  fireEvent.click(await screen.findByRole("button", { name: "登录与验证码调测沙盒" }));
  const frame = await screen.findByTitle("登录与验证码调测沙盒");
  expect(frame.tagName).toBe("IFRAME");
  expect(screen.queryByPlaceholderText(/跟进任务/)).toBeNull();

  const set = await host.personalAppRequest(
    "app-auth-sandbox",
    { action: "setStorage", payload: { key: "k", value: 1 } },
    { channelId: "auth" },
  );
  const denied = await host.personalAppRequest("app-auth-sandbox", {
    action: "fetch",
    payload: { url: "https://example.com" },
  });
  expect(set.ok).toBe(true);
  expect(denied.error?.code).toBe("PERMISSION_DENIED");
});
