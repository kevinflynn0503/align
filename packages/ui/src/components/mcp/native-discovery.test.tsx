import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, within, cleanup, act, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { StoreProvider, useStore } from "../../store.js";
import { SkillsScreen } from "../../screens/skills/index.js";
import { ExtensionsMcp } from "../../screens/settings/extensions-mcp.js";
let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
  vi.restoreAllMocks();
});
function Surface() {
  return (
    <>
      <ExtensionsMcp />
      <output aria-label="destination">{useStore().nav}</output>
    </>
  );
}

test("scans native CLI sources from the platform page and retries a failed provider without changing registrations", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0 });
  let first = true;
  vi.spyOn(host, "runtimeMcp").mockImplementation(async (input) => {
    if (input.runtimeId === "codex" && first) throw new Error("Unreadable");
    return {
      runtimeId: input.runtimeId,
      capturedAt: new Date().toISOString(),
      scope: "complete",
      warnings: [],
      items:
        input.runtimeId === "claude"
          ? [
              {
                id: "native:docs",
                name: "Local docs",
                sourceLabel: "user",
                transport: "http",
                enabled: true,
              },
            ]
          : [],
    };
  });
  const registered = await host.mcpServers();
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <Surface />
      </StoreProvider>
    </MantineProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "扫描本机" }));
  const modal = within(await screen.findByRole("dialog", { name: "扫描本机 MCP" }));
  await modal.findByText("Local docs");
  expect(await modal.findByRole("alert")).toBeTruthy();
  expect(await host.mcpServers()).toEqual(registered);
  first = false;
  fireEvent.click(modal.getByRole("button", { name: "重新扫描" }));
  await modal.findByText("Local docs");
  expect(modal.queryByRole("alert")).toBeNull();
  fireEvent.click(modal.getByRole("button", { name: "在小队中配置" }));
  expect(screen.getByLabelText("destination").textContent).toBe("agents");
});

test.each(["MCP", "Skills"] as const)(
  "starts %s discovery when the runtime catalogue finishes loading",
  async (kind) => {
    localStorage.clear();
    host = new MockHost({ tickMs: 0 });
    const runtimes = await host.runtimes();
    const installed = (await host.skillLibrary()).items;
    let release!: (rows: typeof runtimes) => void;
    vi.spyOn(host, "runtimes").mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const scan = kind === "MCP" ? vi.spyOn(host, "runtimeMcp") : vi.spyOn(host, "runtimeSkills");
    render(
      <MantineProvider>
        <StoreProvider host={host}>{kind === "MCP" ? <Surface /> : <SkillsScreen />}</StoreProvider>
      </MantineProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "扫描本机" }));
    const dialog = within(await screen.findByRole("dialog", { name: `扫描本机 ${kind}` }));
    expect(dialog.queryByText("还没有可扫描的 CLI")).toBeNull();
    await act(async () => {
      release(runtimes);
    });
    await waitFor(() =>
      expect(scan).toHaveBeenCalledWith(expect.objectContaining({ runtimeId: "claude" })),
    );
    expect((await host.skillLibrary()).items).toEqual(installed);
  },
);
