export type WindowMode = "onboarding" | "workbench";

export interface WindowModeTarget {
  setMinimumSize(width: number, height: number): void;
  setSize(width: number, height: number, animate?: boolean): void;
  center(): void;
}

/** The guide shows the conversation beside a live preview of the workbench, so it needs room. */
export const ONBOARDING_WINDOW = { width: 1440, height: 900 } as const;
export const ONBOARDING_MINIMUM = { width: 1100, height: 720 } as const;
export const WORKBENCH_MINIMUM = { width: 960, height: 600 } as const;
export const DEFAULT_WORKBENCH_WINDOW = { width: 1440, height: 920 } as const;

export function applyWindowMode(
  target: WindowModeTarget,
  mode: WindowMode,
  workbench: { width: number; height: number },
  animate = true,
): void {
  if (mode === "onboarding") {
    target.setMinimumSize(ONBOARDING_MINIMUM.width, ONBOARDING_MINIMUM.height);
    target.setSize(ONBOARDING_WINDOW.width, ONBOARDING_WINDOW.height, animate);
  } else {
    target.setMinimumSize(WORKBENCH_MINIMUM.width, WORKBENCH_MINIMUM.height);
    target.setSize(workbench.width, workbench.height, animate);
  }
  target.center();
}
