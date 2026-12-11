import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.stubGlobal("matchMedia", (query: string) => ({
  matches: query.includes("prefers-reduced-motion"),
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  onchange: null,
  dispatchEvent: () => false,
}));

const { PageTransition, ListItem } = await import("./transitions.js");

function Field() {
  return <input aria-label="草稿" />;
}

describe("motion with prefers-reduced-motion", () => {
  it("changes the page at once instead of waiting for the old one to leave", () => {
    const { rerender } = render(
      <PageTransition routeKey="a">
        <p>第一页</p>
      </PageTransition>,
    );
    rerender(
      <PageTransition routeKey="b">
        <p>第二页</p>
      </PageTransition>,
    );
    expect(screen.getByText("第二页")).toBeTruthy();
    expect(screen.queryByText("第一页")).toBeNull();
  });

  it("keeps what the person typed while the same page re-renders", () => {
    const { rerender } = render(
      <PageTransition routeKey="a">
        <Field />
      </PageTransition>,
    );
    fireEvent.change(screen.getByLabelText("草稿"), { target: { value: "写到一半" } });
    rerender(
      <PageTransition routeKey="a">
        <Field />
      </PageTransition>,
    );
    expect((screen.getByLabelText("草稿") as HTMLInputElement).value).toBe("写到一半");
  });

  it("shows list items fully visible from the first paint", () => {
    render(
      <ListItem index={3}>
        <span>一行</span>
      </ListItem>,
    );
    expect(screen.getByText("一行").parentElement?.style.opacity ?? "").toBe("");
  });
});
