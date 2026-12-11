import { expect, it, vi } from "vitest";
import { HostCore } from "./host-core.js";
import { RealHost } from "./real-host.js";
import type { ProjectHost } from "./project-host.js";

it("commits only the latest project intent and cannot reopen a closed client", async () => {
  const pending = new Map<string, (project: ProjectHost) => void>();
  const core = new HostCore({ stateDir: "/tmp/align-selection-unused" });
  const open = vi
    .spyOn(core, "open")
    .mockImplementation((root) => new Promise((resolve) => pending.set(root, resolve)));
  const project = (root: string) =>
    ({
      info: { repoRoot: root },
      attach: vi.fn(),
      detach: vi.fn(),
      subscribe: () => () => undefined,
    }) as unknown as ProjectHost;
  const host = new RealHost(core);
  try {
    const alpha = project("A"),
      beta = project("B"),
      late = project("late");
    const first = host.openProject("A");
    const rejected = expect(first).rejects.toThrow("superseded");
    const second = host.openProject("B");
    pending.get("B")!(beta);
    await second;
    pending.get("A")!(alpha);
    await rejected;
    expect(await host.project()).toEqual(beta.info);
    expect(alpha.attach).not.toHaveBeenCalled();
    const closing = host.openProject("late");
    const closed = expect(closing).rejects.toThrow("closed");
    await host.close();
    pending.get("late")!(late);
    await closed;
    expect(await host.project()).toBeNull();
    expect(late.attach).not.toHaveBeenCalled();
    await expect(host.openProject("again")).rejects.toThrow("closed");
    const other = new RealHost(core);
    const selected = other.openProject("B");
    pending.get("B")!(beta);
    await selected;
    expect(await other.project()).toEqual(beta.info);
    await other.close();
  } finally {
    open.mockRestore();
    await core.close();
  }
});
