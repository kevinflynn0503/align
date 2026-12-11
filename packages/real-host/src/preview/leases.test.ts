import { mkdtemp } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { normalizePreviewWorkspacePath, PreviewLeaseBook } from "./leases.js";

it("projects pending and active leases with normalized workspace paths", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-preview-lease-"));
  const leases = new PreviewLeaseBook();
  const pending = leases.reserve("workspace", `${root}/`);
  expect(leases.snapshots()).toMatchObject([
    {
      workspaceId: "workspace",
      workspacePath: normalizePreviewWorkspacePath(root),
      state: "pending",
      sessionId: null,
    },
  ]);
  let expired!: (path: string) => boolean;
  await leases.withCleanupGuard(async (isLeased) => {
    expired = isLeased;
    expect(isLeased(root)).toBe(true);
  });
  expect(() => expired(root)).toThrow(/preview_cleanup_guard_expired/);
  const name = root.split("/").at(-1)!;
  const caseVariant = root.slice(0, -name.length) + name.toUpperCase();
  expect(leases.isLeased(caseVariant)).toBe(existsSync(caseVariant));
  leases.activate(pending, "session");
  expect(leases.snapshots()[0]).toMatchObject({ state: "active", sessionId: "session" });
  leases.releaseSession("session");
  expect(leases.isLeased(root)).toBe(false);
});

it("rejects new reservations during cleanup and always releases the guard", async () => {
  const root = await mkdtemp(join(tmpdir(), "align-preview-lease-"));
  const leases = new PreviewLeaseBook();
  let finish!: () => void;
  const cleaning = leases.withCleanupGuard(
    () => new Promise<void>((resolve) => (finish = resolve)),
  );
  expect(() => leases.reserve("workspace", root)).toThrow(/正在清理/);
  await expect(leases.withCleanupGuard(async () => undefined)).rejects.toThrow(
    /preview_cleanup_in_progress/,
  );
  finish();
  await cleaning;
  let failedGuard!: (path: string) => boolean;
  await expect(
    leases.withCleanupGuard(async (isLeased) => {
      failedGuard = isLeased;
      throw new Error("cleanup failed");
    }),
  ).rejects.toThrow("cleanup failed");
  expect(() => failedGuard(root)).toThrow(/preview_cleanup_guard_expired/);
  const pending = leases.reserve("workspace", root);
  leases.releaseReservation(pending);
  expect(leases.snapshots()).toEqual([]);
});
