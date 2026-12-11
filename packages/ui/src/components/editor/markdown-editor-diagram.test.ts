import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MarkdownEditor } from "./markdown-editor.js";

const drawn = vi.hoisted(() => ({ render: vi.fn<(code: string) => Promise<string>>() }));
vi.mock("../../lib/mermaid-render.js", async (original) => ({
  ...(await original<typeof import("../../lib/mermaid-render.js")>()),
  renderMermaid: (code: string) => drawn.render(code),
}));

const props = (value: string) => ({
  path: "note.md",
  value,
  quotes: [],
  onChange: () => {},
  onSave: () => {},
  onSelect: () => {},
  onOpenFile: () => {},
});

// a code block mounts its CodeMirror view when it scrolls into view; here it is always in view
class InView {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element) {
    this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as never);
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

beforeEach(() => {
  drawn.render.mockReset();
  vi.stubGlobal("IntersectionObserver", InView);
});

describe("a mermaid fence in the note editor", () => {
  it("opens as the diagram and toggles to its source", async () => {
    drawn.render.mockResolvedValue('<svg role="img" aria-label="流程图"></svg>');
    render(createElement(MarkdownEditor, props("```mermaid\ngraph TD; A-->B\n```\n")));
    expect(await screen.findByRole("img", { name: "流程图" })).toBeTruthy();
    const toggle = await screen.findByRole("button", { name: /源码/ });
    await userEvent.click(toggle);
    expect(await screen.findByRole("button", { name: /预览/ })).toBeTruthy();
  });

  it("shows the parse error inline instead of a blank block", async () => {
    drawn.render.mockRejectedValue(new Error("Parse error on line 1"));
    render(createElement(MarkdownEditor, props("```mermaid\ngraph TD; A--\n```\n")));
    expect(await screen.findByText(/Parse error on line 1/)).toBeTruthy();
  });
});
