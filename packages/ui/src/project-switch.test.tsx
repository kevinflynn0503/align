import type { Area } from "@align/contracts";
import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { StoreProvider, useStore } from "./store.js";

/*
 * A person who moves between projects quickly: nothing of the project they left may show in the
 * one they arrive at, no request may ask one project about another, and no error may surface.
 * The Host answers slowly so that requests of the project being left are still in flight when the
 * next one opens.
 */

const A = "/Users/me/align";
const B = "/Users/me/work/storefront";
const ONLY_IN_B = "仅属于B的频道";

let host: MockHost;
afterEach(() => host?.dispose());

let open!: (root: string) => void;
function Probe() {
  const s = useStore();
  open = s.openProject;
  return (
    <>
      <output aria-label="project">{s.project?.repoRoot ?? ""}</output>
      <output aria-label="error">{s.lastError ?? ""}</output>
      <ul aria-label="work">
        {s.nodes.map((n) => (
          <li key={n.id}>{n.title}</li>
        ))}
      </ul>
    </>
  );
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every Host read that names a project is checked against the project the Host is on right now. */
function watchRequests(refused: string[]) {
  const methods = [
    "annotations",
    "channelPins",
    "contextResources",
    "projectPeople",
    "readOnboarding",
    "projectConfiguration",
    "boardEntries",
    "boardClaims",
  ] as const;
  for (const method of methods) {
    const original = (host as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[
      method
    ];
    if (typeof original !== "function") continue;
    (host as unknown as Record<string, unknown>)[method] = async (...args: unknown[]) => {
      const named = args.find((a) => a === A || a === B);
      if (named !== undefined && named !== host.state.project?.repoRoot) refused.push(method);
      await wait(8);
      return original.apply(host, args);
    };
  }
  for (const method of ["areas", "tasks", "agents", "tables"] as const) {
    const original = host[method].bind(host) as () => Promise<unknown>;
    (host as unknown as Record<string, unknown>)[method] = async () => {
      await wait(12);
      return original();
    };
  }
}

it("moves between projects quickly without foreign data, cross-project requests or errors", async () => {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  const refused: string[] = [];
  render(
    <MantineProvider>
      <Notifications />
      <StoreProvider host={host}>
        <Probe />
      </StoreProvider>
    </MantineProvider>,
  );
  const shown = () => screen.getByRole("list", { name: "work" }).textContent ?? "";
  await waitFor(() => expect(screen.getByLabelText("project").textContent).toBe(A));
  await waitFor(() => expect(shown()).toContain("登录与账户"));
  watchRequests(refused);

  // Project B has a channel of its own.
  await act(async () => open(B));
  await waitFor(() => expect(screen.getByLabelText("project").textContent).toBe(B));
  const area = [...host.state.areas.values()][0] as Area;
  host.state.areas.set("only-in-b", { ...area, id: "only-in-b", title: ONLY_IN_B });
  host.bus.emit("areas");
  await waitFor(() => expect(shown()).toContain(ONLY_IN_B));

  // Back and forth without waiting for anything.
  await act(async () => {
    for (let round = 0; round < 6; round++) {
      open(A);
      open(B);
      await wait(2);
    }
    open(A);
  });
  await waitFor(() => expect(screen.getByLabelText("project").textContent).toBe(A));
  await waitFor(() => expect(shown()).toContain("登录与账户"));
  await wait(150);
  expect(shown()).not.toContain(ONLY_IN_B);

  await act(async () => open(B));
  await waitFor(() => expect(shown()).toContain(ONLY_IN_B));
  await wait(150);
  expect(shown()).not.toContain("登录与账户");

  expect(refused).toEqual([]);
  expect(screen.getByLabelText("error").textContent).toBe("");
  expect(document.body.textContent).not.toMatch(/项目已切换|different project/);
});
