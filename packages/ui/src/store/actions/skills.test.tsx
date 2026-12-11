import { MockHost } from "@align/mock";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HostProvider } from "../../host/context.js";
import { StoreCtx } from "../context.js";
import type { Store } from "../types.js";
import { useSkillLibraryActions } from "./skills.js";

afterEach(cleanup);
it("refuses a binding whose project changed while its Agent read was pending", async () => {
  const host = new MockHost({ tickMs: 0 });
  const project = (await host.project())!;
  const agent = (await host.agents())[0]!;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const agents = vi.spyOn(host, "agents").mockImplementationOnce(async () => {
    await pending;
    return [agent];
  });
  const update = vi.spyOn(host, "updateAgent");
  function Bind() {
    const { bind } = useSkillLibraryActions();
    const submit = () =>
      void bind
        .mutateAsync({ name: "review", sha: "a".repeat(64), agentId: agent.id })
        .catch(() => {});
    return (
      <>
        <button onClick={submit}>Bind</button>
        {bind.error && <p role="alert">{String(bind.error)}</p>}
      </>
    );
  }
  try {
    render(
      <HostProvider host={host}>
        <StoreCtx.Provider value={{ project } as Store}>
          <Bind />
        </StoreCtx.Provider>
      </HostProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Bind" }));
    await waitFor(() => expect(agents).toHaveBeenCalled());
    await act(async () => {
      await host.openProject("/skill-project-b");
      release();
    });
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(update).not.toHaveBeenCalled();
    expect((await host.agents())[0]?.skills).toEqual(agent.skills);
  } finally {
    cleanup();
    host.dispose();
  }
});
