import { configure } from "@testing-library/dom";
import { cleanup } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterEach } from "vitest";

// Exit transitions finish at once: a screen that is animating out must not be
// what a test (or a fast person) ends up clicking.
MotionGlobalConfig.skipAnimations = true;

// Store readbacks and lazy dialogs can exceed Testing Library's default 1 s
// during the workspace gate. Keep a bounded wait inside the 15 s test budget.
configure({ asyncUtilTimeout: 5_000 });

afterEach(() => cleanup());

// The suite reads the Chinese copy; the UI follows the system language when nothing is stored.
Object.defineProperty(navigator, "languages", { value: ["zh-CN"], configurable: true });

// happy-dom lacks these; Mantine, motion and the canvas probe them at mount.
if (!("ResizeObserver" in globalThis)) {
  class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Object.assign(globalThis, { ResizeObserver });
}
if (!window.matchMedia) {
  window.matchMedia = (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
if (!("fonts" in document)) {
  Object.defineProperty(document, "fonts", {
    value: { addEventListener() {}, removeEventListener() {}, ready: Promise.resolve() },
  });
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
if (!Element.prototype.scrollTo) Element.prototype.scrollTo = () => {};
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}
