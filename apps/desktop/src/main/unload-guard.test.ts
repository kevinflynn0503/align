import { expect, it, vi } from "vitest";

import { UnloadGuard, type LeaveKind } from "./unload-guard.js";

function setup(answer: boolean) {
  const ask = vi.fn(async (_id: number, _kind: LeaveKind) => answer);
  const repeat = vi.fn();
  return { guard: new UnloadGuard({ ask, repeat }), ask, repeat };
}

it("asks once about the update restart and repeats it with every refusal ignored", async () => {
  const { guard, ask, repeat } = setup(true);
  guard.intend("update");
  guard.intend("close");
  expect(guard.refused(1)).toBe(false);
  expect(guard.refused(2)).toBe(false);
  await vi.waitFor(() => expect(repeat).toHaveBeenCalledWith("update", 1));
  expect(ask).toHaveBeenCalledOnce();
  expect(ask).toHaveBeenCalledWith(1, "update");
  expect([guard.refused(1), guard.refused(2)]).toEqual([true, true]);
});

it("staying keeps the window and forgets the quit, so a later close asks about closing", async () => {
  const { guard, ask, repeat } = setup(false);
  guard.intend("quit");
  expect(guard.refused(1)).toBe(false);
  await vi.waitFor(() => expect(ask).toHaveBeenCalledWith(1, "quit"));
  await Promise.resolve();
  expect(repeat).not.toHaveBeenCalled();
  expect(guard.refused(1)).toBe(false);
  await vi.waitFor(() => expect(ask).toHaveBeenLastCalledWith(1, "close"));
});
