import type { PersonalAppView } from "@align/contracts";
import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { PersonalAppsScreen } from "./index.js";

afterEach(cleanup);

const APP: PersonalAppView = {
  manifest: {
    id: "release-radar",
    title: "发版雷达",
    subtitle: "聚合阻塞项与候选构建状态",
    version: "1.2.0",
    entry: "index.html",
    slots: ["sidebar-personal-app", "channel-pinned-tab"],
    permissions: ["read-work", "storage"],
  },
  enabled: true,
  entryUrl: "align-app://release-radar/index.html",
  pinnedChannelIds: ["frontend"],
  sourceCode: "<div>Release Radar</div>",
  updatedAt: "2026-12-06T00:00:00.000Z",
};

test("toggles #频道 bindings and dispatches Creator Mode prompts and source edits", () => {
  const onSetAppChannels = vi.fn();
  const onAskCreatorAgent = vi.fn();
  const onSaveApp = vi.fn();

  render(
    <MantineProvider>
      <PersonalAppsScreen
        apps={[APP]}
        areas={[
          { id: "frontend", title: "前端" },
          { id: "backend", title: "后端" },
        ]}
        projectId="proj-1"
        onSetAppChannels={onSetAppChannels}
        onAskCreatorAgent={onAskCreatorAgent}
        onSaveApp={onSaveApp}
      />
    </MantineProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "详情" }));
  const manifest = screen.getByRole("complementary", { name: "应用清单" });
  expect(within(manifest).getByText("私有存储")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: /固定到频道/ }));
  const frontendBtn = screen.getByRole("button", { name: "前端" });
  const backendBtn = screen.getByRole("button", { name: "后端" });
  expect(frontendBtn.getAttribute("aria-pressed")).toBe("true");
  expect(backendBtn.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(backendBtn);
  expect(onSetAppChannels).toHaveBeenLastCalledWith("release-radar", "proj-1", [
    "frontend",
    "backend",
  ]);
  expect(backendBtn.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(frontendBtn);
  expect(onSetAppChannels).toHaveBeenLastCalledWith("release-radar", "proj-1", ["backend"]);

  fireEvent.click(screen.getByRole("button", { name: "修改" }));
  const promptInput = screen.getByRole("textbox", { name: "Creator 模式指令" });
  fireEvent.change(promptInput, { target: { value: "增加按负责人筛选的胶囊栏" } });
  fireEvent.click(screen.getByRole("button", { name: "发送给 Ada" }));
  expect(onAskCreatorAgent).toHaveBeenCalledWith(
    "增加按负责人筛选的胶囊栏",
    expect.objectContaining({ manifest: APP.manifest }),
  );
  expect((promptInput as HTMLInputElement).value).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "查看源码" }));
  fireEvent.change(screen.getByRole("textbox", { name: "个人应用源码" }), {
    target: { value: "<main>Updated</main>" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存源码" }));
  expect(onSaveApp).toHaveBeenCalledWith(
    expect.objectContaining({ id: "release-radar", sourceCode: "<main>Updated</main>" }),
  );
});
