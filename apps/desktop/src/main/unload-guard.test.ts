import { expect, it, vi } from "vitest";

import { UnloadGuard, type LeaveKind } from "./unload-guard.js";

function setup(answer: boolean, repeats = true) {
  let now = 0;
  const ask = vi.fn(async (_id: number, _kind: LeaveKind) => answer);
  const repeat = vi.fn((_kind: LeaveKind, _id: number) => repeats);
  const guard = new UnloadGuard({ ask, repeat, now: () => now });
  return { guard, ask, repeat, later: (ms: number) => (now += ms) };
}

it("asks once about the update restart and repeats it with every refusal ignored", async () => {
  const { guard, ask, repeat } = setup(true);
  guard.intend("update");
  guard.intend("close", 1);
  expect(guard.refused(1)).toBe(false);
  expect(guard.refused(2)).toBe(false);
  await vi.waitFor(() => expect(repeat).toHaveBeenCalledWith("update", 1));
  expect(ask).toHaveBeenCalledOnce();
  expect(ask).toHaveBeenCalledWith(1, "update");
  expect([guard.refused(1), guard.refused(2)]).toEqual([true, true]);
});

it("staying forgets the quit; a later close asks about closing, a reload is not asked about", async () => {
  const { guard, ask, repeat } = setup(false);
  guard.intend("quit");
  expect(guard.refused(1)).toBe(false);
  await vi.waitFor(() => expect(ask).toHaveBeenCalledWith(1, "quit"));
  await Promise.resolve();
  expect(repeat).not.toHaveBeenCalled();
  expect(guard.refused(1)).toBe(false);
  expect(ask).toHaveBeenCalledOnce();
  guard.intend("close", 1);
  expect(guard.refused(1)).toBe(false);
  await vi.waitFor(() => expect(ask).toHaveBeenLastCalledWith(1, "close"));
});

it("an update that can no longer start, fails or goes stale stops counting for later refusals", async () => {
  const { guard, ask, later } = setup(true, false);
  guard.intend("update");
  guard.refused(1);
  await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
  await Promise.resolve();
  // Leaving restarted nothing: refusals stand again and nothing is taken for an update.
  expect(guard.refused(1)).toBe(false);
  expect(ask).toHaveBeenCalledOnce();
  guard.intend("update");
  guard.cancel();
  expect(guard.refused(1)).toBe(false);
  guard.intend("update");
  later(10 * 60_000);
  expect(guard.refused(1)).toBe(false);
  expect(ask).toHaveBeenCalledOnce();
});
