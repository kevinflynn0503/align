import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { StoreProvider, useStore } from "../store.js";
import type { Store } from "./types.js";

let host: MockHost;
afterEach(() => host?.dispose());

async function boot() {
  localStorage.clear();
  host = new MockHost({ tickMs: 0, seeded: true });
  let store!: Store;
  const Capture = () => {
    store = useStore();
    return null;
  };
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <Capture />
      </StoreProvider>
    </MantineProvider>,
  );
  await waitFor(() => expect(store.project).toBeTruthy());
  return () => store;
}

it("saves channel members with their settings and makes each the owner of its channels", async () => {
  const store = await boot();
  const [channel] = await host.areas();
  let saved: Awaited<ReturnType<Store["createChannelAgents"]>> = [];
  await act(async () => {
    saved = await store().createChannelAgents([
      {
        name: "Reviewer",
        role: "reviewer",
        runtime: "codex",
        model: "",
        effort: "high",
        channelIds: [channel!.id],
      },
    ]);
  });
  expect(saved).toHaveLength(1);
  const agent = (await host.agents()).find((entry) => entry.id === saved[0]!.id);
  expect(agent).toMatchObject({ role: "reviewer", effort: "high", isolation: "worktree" });
  expect((await host.areas()).find((area) => area.id === channel!.id)?.owner).toEqual({
    kind: "agent",
    id: agent!.id,
  });
});

it("hides the built-in apps a person did not keep and shows them again", async () => {
  const store = await boot();
  const visible = async () =>
    Object.fromEntries(
      (await host.projectConfiguration!(store().project!.repoRoot)).navigation.items
        .filter((item) => ["notes", "memories", "ui-kit"].includes(item.id))
        .map((item) => [item.id, item.visible]),
    );
  await act(async () => void (await store().setAppsVisible(["notes"])));
  expect(await visible()).toEqual({ notes: true, memories: false, "ui-kit": false });
  await act(async () => void (await store().setAppsVisible(["notes", "memories", "ui-kit"])));
  expect(await visible()).toEqual({ notes: true, memories: true, "ui-kit": true });
});

it("saves a personal app from a title and source alone", async () => {
  const store = await boot();
  let app: Awaited<ReturnType<Store["savePersonalApp"]>> = null;
  await act(async () => {
    app = await store().savePersonalApp({ title: "Standup", sourceCode: "<p>hi</p>" });
  });
  expect(app).toMatchObject({ manifest: { title: "Standup" } });
  expect((await host.personalApps!()).some((entry) => entry.manifest.title === "Standup")).toBe(
    true,
  );
});
