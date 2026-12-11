import { MantineProvider } from "@mantine/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ErrorBoundary } from "./error-boundary.js";

let broken = true;
function Fragile() {
  if (broken) throw new Error("render failed");
  return <p>back again</p>;
}

describe("a region that fails", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the failure in place, keeps the rest of the window, and can try again", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(
      <MantineProvider>
        <p>the rest</p>
        <ErrorBoundary>
          <Fragile />
        </ErrorBoundary>
      </MantineProvider>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("the rest")).toBeTruthy();
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "重试" }));
    expect(screen.getByText("back again")).toBeTruthy();
  });
});
