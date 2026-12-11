import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { Markdown } from "./markdown.js";

const drawn = vi.hoisted(() => ({ render: vi.fn<(code: string) => Promise<string>>() }));
vi.mock("../lib/mermaid-render.js", async (original) => ({
  ...(await original<typeof import("../lib/mermaid-render.js")>()),
  renderMermaid: (code: string) => drawn.render(code),
}));

beforeEach(() => {
  drawn.render.mockReset();
});

describe("Markdown diagrams", () => {
  it("draws a mermaid fence as a diagram and lets the reader switch to its source", async () => {
    drawn.render.mockResolvedValue('<svg role="img" aria-label="流程图"></svg>');
    render(<Markdown content={"```mermaid\ngraph TD; A-->B\n```"} compact />);
    expect(await screen.findByRole("img", { name: "流程图" })).toBeTruthy();
    expect(screen.queryByText(/A-->B/)).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "源码" }));
    expect(screen.getByText(/A-->B/)).toBeTruthy();
    expect(screen.queryByRole("img", { name: "流程图" })).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "预览" }));
    expect(await screen.findByRole("img", { name: "流程图" })).toBeTruthy();
  });

  it("shows the error and the source for a diagram that does not parse", async () => {
    drawn.render.mockRejectedValue(new Error("Parse error on line 1"));
    render(<Markdown content={"```mermaid\ngraph TD; A--\n```"} />);
    expect(await screen.findByText(/Parse error on line 1/)).toBeTruthy();
    expect(screen.getByText(/graph TD; A--/)).toBeTruthy();
  });
});

describe("Markdown blocks", () => {
  it("keeps a fenced code block's text whole, language known or not", async () => {
    const code = "const x: number = 1;\nconsole.log(x);";
    render(<Markdown content={"```ts\n" + code + "\n```\n\n```nope\nplain\n```"} />);
    await waitFor(() =>
      expect(
        screen.getByText((_, el) => el?.tagName === "CODE" && el.textContent === code),
      ).toBeTruthy(),
    );
    expect(screen.getByText("plain")).toBeTruthy();
  });

  it("starts a numbered list where the author did", () => {
    render(<Markdown content={"3. three\n4. four"} />);
    expect(screen.getByRole("list").getAttribute("start")).toBe("3");
  });

  it("renders tables, task lists, footnotes and quotes", () => {
    render(
      <Markdown
        content={[
          "| 列 | 值 |",
          "| --- | --- |",
          "| a | b |",
          "",
          "- [x] 完成",
          "- [ ] 待办",
          "",
          "> 引用",
          "",
          "注[^1]",
          "",
          "[^1]: 脚注内容",
        ].join("\n")}
      />,
    );
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.getByText("引用")).toBeTruthy();
    expect(screen.getByText("脚注内容")).toBeTruthy();
  });

  it("shows raw HTML as inert text rather than as elements", () => {
    const { container } = render(<Markdown content={'<img src="x" onerror="alert(1)"> hi'} />);
    expect(container.querySelector("img")).toBeNull();
  });
});
