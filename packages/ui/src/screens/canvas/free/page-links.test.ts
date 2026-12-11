import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it, vi } from "vitest";

vi.mock("@excalidraw/excalidraw", () => ({
  newElementWith: (element: Record<string, unknown>, update: Record<string, unknown>) => ({
    ...element,
    ...update,
    version: Number(element["version"] ?? 0) + 1,
  }),
}));

import {
  PAGE_LINK_PREFIX,
  pageLink,
  pageLinkTarget,
  prototypeHotspots,
  prototypePages,
  selectedPrototypeShape,
  withPageTarget,
} from "./page-links.js";

const element = (value: Record<string, unknown>) =>
  ({
    id: "element",
    type: "rectangle",
    isDeleted: false,
    frameId: null,
    link: null,
    version: 1,
    versionNonce: 1,
    updated: 1,
    ...value,
  }) as unknown as ExcalidrawElement;

describe("prototype page links", () => {
  const elements = [
    element({ id: "login", type: "frame", name: "登录页" }),
    element({ id: "home", type: "frame", name: "首页" }),
    element({ id: "button", frameId: "login", link: pageLink("home") }),
    element({ id: "button-label", type: "text", text: "继续", containerId: "button" }),
  ];

  it("uses frame identities as pages and a portable internal link", () => {
    expect(prototypePages(elements)).toEqual([
      { id: "login", title: "登录页" },
      { id: "home", title: "首页" },
    ]);
    expect(pageLinkTarget(pageLink("home"))).toBe("home");
    expect(pageLinkTarget("https://example.com")).toBeNull();
    expect(pageLinkTarget(`${PAGE_LINK_PREFIX}%E0%A4%A`)).toBeNull();
  });

  it("leaves fallback labels for the localized UI", () => {
    expect(prototypePages([element({ id: "page", type: "frame", name: null })])[0]?.title).toBe(
      "1",
    );
    expect(
      prototypeHotspots(
        [
          element({ id: "page", type: "frame" }),
          element({ id: "target", type: "frame" }),
          element({ id: "shape", frameId: "page", link: pageLink("target") }),
        ],
        "page",
      )[0]?.label,
    ).toBe("");
  });

  it("resolves a selected bound label to its shape and changes only its link", () => {
    expect(selectedPrototypeShape(elements, { "button-label": true })?.id).toBe("button");
    const changed = withPageTarget(elements, { "button-label": true }, "login")!;
    expect(pageLinkTarget(changed.find((item) => item.id === "button")?.link)).toBe("login");
    expect(changed.filter((item) => item !== elements[changed.indexOf(item)])).toHaveLength(1);
    expect(withPageTarget(elements, { login: true }, "home")).toBeNull();
    expect(withPageTarget(elements, { button: true, home: true }, "home")).toBeNull();
  });

  it("labels a hotspot from bound text and makes a deleted target explicitly invalid", () => {
    expect(prototypeHotspots(elements, "login")).toEqual([
      {
        id: "button",
        label: "继续",
        pageId: "login",
        targetId: "home",
        valid: true,
      },
    ]);
    expect(
      prototypeHotspots(
        elements.map((item) => (item.id === "home" ? element({ ...item, isDeleted: true }) : item)),
        "login",
      )[0]?.valid,
    ).toBe(false);
  });
});
