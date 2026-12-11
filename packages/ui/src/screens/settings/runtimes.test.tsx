import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { Workbench } from "../../index.js";

/*
 * 设置 › 运行时 (32 §5.3): the page shows what the Host's last probe found, a
 * person can name a binary, and "重新探测" asks the Host to look again — the
 * status word on the page follows what the Host answers.
 */

let host: MockHost;

beforeAll(() => (MotionGlobalConfig.skipAnimations = true));
afterAll(() => (MotionGlobalConfig.skipAnimations = false));
afterEach(() => host?.dispose());

const sidebar = () => within(document.querySelector("aside")!);
const main = () => within(document.querySelector("main")!);
const cliRow = (key: string) => within(document.querySelector(`[data-cli="${key}"]`)!);
const runtimeRow = (id: string) => within(document.querySelector(`[data-runtime="${id}"]`)!);
const openCli = (key: string) => fireEvent.click(cliRow(key).getByText(/连接.*高级设置/));
async function boot() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  await screen.findByRole("complementary", { name: "项目导航" });
  fireEvent.click(sidebar().getByRole("button", { name: "设置" }));
  await screen.findByRole("heading", { name: "设置" });
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "设置分类" })).getByRole("button", {
      name: /^CLI/,
    }),
  );
  await waitFor(() => expect(document.querySelector('[data-cli="claude"]')).not.toBeNull());
}

describe("settings › runtimes", () => {
  it("lists every runtime the Host knows with its status, version and binary", async () => {
    await boot();
    const claude = cliRow("claude");
    expect(claude.getAllByText("可用").length).toBeGreaterThan(0);
    expect(claude.getAllByText("2.1.220").length).toBeGreaterThan(0);
    openCli("claude");
    expect(claude.getByText("/usr/local/bin/claude")).toBeTruthy();
    const cursor = cliRow("cursor");
    expect(cursor.getAllByText("未安装").length).toBeGreaterThan(0);
    openCli("cursor");
    expect(cursor.getByText(/did not answer/)).toBeTruthy();
    expect(main().getAllByText("ACP").length).toBeGreaterThan(0);
  });

  it("names a binary, re-probes, and the status word follows the Host", async () => {
    await boot();
    openCli("cursor");
    const input = runtimeRow("acp:cursor").getByRole("textbox", { name: "指定 Cursor 的二进制" });
    fireEvent.change(input, { target: { value: "/opt/cursor/agent" } });
    fireEvent.blur(input);
    await waitFor(async () =>
      expect((await host.runtimes()).find((r) => r.id === "acp:cursor")?.binaryOverride).toBe(
        "/opt/cursor/agent",
      ),
    );
    // still missing: only a probe decides the status
    expect(runtimeRow("acp:cursor").getByText("未安装")).toBeTruthy();

    fireEvent.click(cliRow("cursor").getByRole("button", { name: "检查" }));
    await waitFor(() => expect(cliRow("cursor").getAllByText("可用").length).toBeGreaterThan(0));
    expect(runtimeRow("acp:cursor").getByText("/opt/cursor/agent")).toBeTruthy();
    expect(runtimeRow("acp:cursor").queryByText("未安装")).toBeNull();
    expect((await host.runtimes()).find((r) => r.id === "acp:cursor")?.status).toBe("ready");
  });

  it("clears a binary override with an empty field", async () => {
    await boot();
    await host.setRuntimeBinary("codex", "/tmp/codex");
    openCli("codex");
    const input = await waitFor(() => {
      const el = runtimeRow("codex").getByRole("textbox", { name: "指定 Codex 的二进制" });
      expect((el as HTMLInputElement).value).toBe("/tmp/codex");
      return el;
    });
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    await waitFor(async () =>
      expect((await host.runtimes()).find((r) => r.id === "codex")?.binaryOverride).toBeUndefined(),
    );
  });

  it("saves KEY=VALUE lines as the CLI's environment variables and shows how many are set", async () => {
    await boot();
    openCli("claude");
    const claude = runtimeRow("claude");
    fireEvent.click(claude.getByRole("button", { name: "编辑环境变量" }));
    const editor = claude.getByRole("textbox", { name: "Claude Code 的环境变量" });
    fireEvent.change(editor, {
      target: {
        value: [
          "# the claude on PATH is a guard wrapper",
          "CLAUDE_GUARD_ASSUME_YES=1",
          "",
          'HTTPS_PROXY="http://127.0.0.1:7890"',
          "not a variable",
        ].join("\n"),
      },
    });
    fireEvent.click(claude.getByRole("button", { name: "保存" }));
    await waitFor(async () =>
      expect((await host.runtimes()).find((r) => r.id === "claude")?.env).toEqual({
        CLAUDE_GUARD_ASSUME_YES: "1",
        HTTPS_PROXY: "http://127.0.0.1:7890",
      }),
    );
    await waitFor(() => expect(claude.getByText("2 个变量")).toBeTruthy());
    // the other CLIs are untouched
    expect(runtimeRow("codex").getByText("未设置")).toBeTruthy();
  });

  it("reopens the saved variables for editing and clears them", async () => {
    await boot();
    await host.setRuntimeEnv("codex", { OPENAI_BASE_URL: "http://127.0.0.1:1" });
    openCli("codex");
    const codex = runtimeRow("codex");
    await waitFor(() => expect(codex.getByText("1 个变量")).toBeTruthy());
    fireEvent.click(codex.getByRole("button", { name: "编辑环境变量" }));
    const editor = codex.getByRole("textbox", { name: "Codex 的环境变量" });
    expect((editor as HTMLTextAreaElement).value).toBe("OPENAI_BASE_URL=http://127.0.0.1:1");

    fireEvent.click(codex.getByRole("button", { name: "清除" }));
    await waitFor(async () =>
      expect((await host.runtimes()).find((r) => r.id === "codex")?.env).toBeUndefined(),
    );
    await waitFor(() => expect(codex.getByText("未设置")).toBeTruthy());
  });
});
