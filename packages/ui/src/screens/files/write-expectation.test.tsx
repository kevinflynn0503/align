import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { StoreProvider } from "../../store.js";
import { theme } from "../../theme.js";
import { useFileSave } from "./save.js";

/*
 * D-3, the UI half. `store/types.ts` declared `writeFile(path, content)` and
 * `store/actions/files.ts` passed three arguments, so the Host's
 * `expectedContent` — the one thing that turns a concurrent edit into a refusal
 * instead of a silent loss — never left the renderer, and
 * `workflow-store.ts`'s `FILE_CONTENT_CONFLICT` branch could not run.
 *
 * The editor's own read-back cannot catch this: it reads back the bytes it just
 * wrote, so `actual === job.text` holds and the save reports success. Both
 * tests here put a second writer between the editor's read and its save.
 */

const BASE = "第一版\n";

/*
 * `save.ts` keeps its sessions in a module-level map keyed by repository and
 * path, so that drafts survive a pane switch. Each test therefore needs its own
 * path or it inherits the previous one's conflict state.
 */
async function harness(path: string) {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  await host.writeFile(path, BASE);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MantineProvider theme={theme}>
      <StoreProvider host={host}>{children}</StoreProvider>
    </MantineProvider>
  );
  const view = renderHook(() => useFileSave(path), { wrapper });
  await waitFor(() => expect(view.result.current.state).toBeDefined());
  // What the file screen does once the document has loaded.
  act(() => view.result.current.observe(BASE));
  return { host, view };
}

const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
};

it("sends the bytes it last saw, so the Host can refuse a competing edit", async () => {
  const path = ".work/notes/refused.md";
  const { host, view } = await harness(path);
  const writes = vi.spyOn(host, "writeFile");

  // The Agent writes while the person is typing.
  await host.writeFile(path, "Agent 改的版本\n");
  act(() => view.result.current.saveNow("人改的版本\n"));
  await settle();

  expect(writes).toHaveBeenCalled();
  const call = writes.mock.calls.at(-1)!;
  expect(call[1]).toBe("人改的版本\n");
  // The fourth argument is the whole fix: the bytes the editor had, not the
  // bytes it is writing, and never undefined on a file it did not create.
  expect(call[3]).toBe(BASE);

  // And the Host's refusal has to reach the editor as a conflict over the other
  // writer's bytes, with the draft kept — not as a save that claimed success.
  await waitFor(() => expect(view.result.current.conflict).toBe(true));
  expect(view.result.current.state).toBe("dirty");
  expect(view.result.current.error).toBeNull();
  expect(await host.readFile(path)).toBe("Agent 改的版本\n");
});

it("loses the other writer's bytes when the expectation is withheld", async () => {
  // The control case: the same interleaving with the expectation dropped, as the
  // store action did. No error, no conflict — the Agent's version is gone.
  const path = ".work/notes/lost.md";
  const { host, view } = await harness(path);
  await host.writeFile(path, "Agent 改的版本\n");
  const writes = vi
    .spyOn(host, "writeFile")
    .mockImplementation(async (target, content) => void host.state.files.set(target, content));

  act(() => view.result.current.saveNow("人改的版本\n"));
  await settle();

  expect(writes).toHaveBeenCalled();
  expect(writes.mock.calls.at(-1)?.[3]).toBe(BASE);
  expect(host.state.files.get(path)).toBe("人改的版本\n");
  expect(view.result.current.conflict).toBe(false);
});

it("saves normally when nobody else touched the file", async () => {
  const path = ".work/notes/clean.md";
  const { host, view } = await harness(path);
  const writes = vi.spyOn(host, "writeFile");
  act(() => view.result.current.saveNow("人改的版本\n"));
  await settle();
  expect(writes.mock.calls.at(-1)?.[3]).toBe(BASE);
  await waitFor(() => expect(view.result.current.state).toBe("saved"));
  expect(view.result.current.conflict).toBe(false);
  expect(await host.readFile(path)).toBe("人改的版本\n");
});
