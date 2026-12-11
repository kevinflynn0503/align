import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { McpEditor } from "./editor.js";

test("edits HTTP through the visual form and JSON without storing a credential value", async () => {
  const saved = vi.fn(async () => {}),
    closed = vi.fn();
  render(
    <MantineProvider>
      <McpEditor onSave={saved} onClose={closed} />
    </MantineProvider>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "MCP 名称" }), {
    target: { value: "remote" },
  });
  fireEvent.click(screen.getByRole("radio", { name: "Streamable HTTP" }));
  fireEvent.change(screen.getByRole("textbox", { name: "MCP 服务地址" }), {
    target: { value: "https://example.com/mcp" },
  });
  fireEvent.change(
    screen.getByRole("textbox", { name: "HTTP 请求头引用（请求头名=来源变量名）" }),
    { target: { value: "Authorization=Bearer plaintext-must-not-save" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "保存 MCP" }));
  await screen.findByRole("alert");
  expect(saved).not.toHaveBeenCalled();
  fireEvent.change(
    screen.getByRole("textbox", { name: "HTTP 请求头引用（请求头名=来源变量名）" }),
    { target: { value: "Authorization=MCP_AUTH_HEADER" } },
  );
  fireEvent.click(screen.getByRole("radio", { name: "JSON" }));
  const json = screen.getByRole("textbox", { name: "MCP 配置 JSON" }) as HTMLTextAreaElement;
  expect(JSON.parse(json.value)).toEqual({
    transport: "http",
    url: "https://example.com/mcp",
    headers: { Authorization: "MCP_AUTH_HEADER" },
  });
  fireEvent.change(json, {
    target: {
      value: JSON.stringify({
        transport: "http",
        url: "https://other.example/mcp",
        headers: { Authorization: "MCP_AUTH_HEADER" },
      }),
    },
  });
  fireEvent.click(screen.getByRole("radio", { name: "可视化" }));
  expect((screen.getByRole("textbox", { name: "MCP 服务地址" }) as HTMLInputElement).value).toBe(
    "https://other.example/mcp",
  );
  fireEvent.click(screen.getByRole("button", { name: "保存 MCP" }));
  await waitFor(() =>
    expect(saved).toHaveBeenCalledWith({
      name: "remote",
      enabled: true,
      definition: {
        transport: "http",
        url: "https://other.example/mcp",
        headers: { Authorization: "MCP_AUTH_HEADER" },
      },
    }),
  );
  expect(closed).toHaveBeenCalledOnce();
});

test("preserves a server identity and revision when renaming, and retains rejected input for retry", async () => {
  const saved = vi.fn().mockRejectedValueOnce(new Error("stale")).mockResolvedValueOnce(undefined),
    closed = vi.fn();
  render(
    <MantineProvider>
      <McpEditor
        initial={{
          id: "stable-id",
          revision: "expected",
          name: "before",
          enabled: true,
          definition: {
            transport: "stdio",
            command: "node",
            args: ["server.js"],
            env: { API_KEY: "PROJECT_API_KEY" },
          },
        }}
        onSave={saved}
        onClose={closed}
      />
    </MantineProvider>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "MCP 名称" }), {
    target: { value: "after" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存 MCP" }));
  expect((await screen.findByRole("alert")).textContent).toContain("stale");
  expect(closed).not.toHaveBeenCalled();
  expect((screen.getByRole("textbox", { name: "MCP 名称" }) as HTMLInputElement).value).toBe(
    "after",
  );
  fireEvent.click(screen.getByRole("button", { name: "保存 MCP" }));
  await waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(saved.mock.calls[1]?.[0]).toMatchObject({
    id: "stable-id",
    revision: "expected",
    name: "after",
    definition: { env: { API_KEY: "PROJECT_API_KEY" } },
  });
});
