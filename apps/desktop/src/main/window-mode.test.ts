import { describe, expect, it, vi } from "vitest";

import {
  applyWindowMode,
  DEFAULT_WORKBENCH_WINDOW,
  ONBOARDING_MINIMUM,
  ONBOARDING_WINDOW,
  WORKBENCH_MINIMUM,
} from "./window-mode.js";

function target() {
  return {
    setMinimumSize: vi.fn(),
    setSize: vi.fn(),
    center: vi.fn(),
  };
}

describe("native onboarding window mode", () => {
  it("uses a compact native surface for the guide", () => {
    const win = target();

    applyWindowMode(win, "onboarding", DEFAULT_WORKBENCH_WINDOW);

    expect(win.setMinimumSize).toHaveBeenCalledWith(
      ONBOARDING_MINIMUM.width,
      ONBOARDING_MINIMUM.height,
    );
    expect(win.setSize).toHaveBeenCalledWith(
      ONBOARDING_WINDOW.width,
      ONBOARDING_WINDOW.height,
      true,
    );
    expect(win.center).toHaveBeenCalledOnce();
  });

  it("restores the saved workbench size after the guide", () => {
    const win = target();
    const saved = { width: 1536, height: 960 };

    applyWindowMode(win, "workbench", saved);

    expect(win.setMinimumSize).toHaveBeenCalledWith(
      WORKBENCH_MINIMUM.width,
      WORKBENCH_MINIMUM.height,
    );
    expect(win.setSize).toHaveBeenCalledWith(saved.width, saved.height, true);
    expect(win.center).toHaveBeenCalledOnce();
  });
});
