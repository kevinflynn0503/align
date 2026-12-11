import type { Change, Host, HostConnectionState, Project } from "@align/contracts";
import { act, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { useHostConnection } from "./connection.js";
import { HostProvider } from "./context.js";
import { useFileContentQuery } from "./queries.js";

// A compact event fixture keeps the test focused on observable cache behaviour.
// prettier-ignore
const state = (status: HostConnectionState["status"], epoch: number, repoRoot: string): HostConnectionState => ({ status, epoch, repoRoot, retryable: status !== "ready", reason: status === "disconnected" ? "socket lost" : null, changedAt: "test" });

it("keeps stale data disconnected and rejects an old same-root response after ready", async () => {
  const root = "/repos/alpha";
  let connection!: (state: HostConnectionState) => void;
  let change!: (value: Change) => void;
  let alphaReads = 0,
    reconnects = 0,
    finishOld!: (value: string) => void,
    resume!: () => void;
  const late = new Promise<string>((resolve) => (finishOld = resolve));
  const reconnect = new Promise<void>((resolve) => (resume = resolve));
  const roots: (string | undefined)[] = [];
  const host = {
    project: async () => ({ id: root, name: root.split("/").at(-1), repoRoot: root }) as Project,
    readFile: async (_path: string, expectedRoot?: string) => {
      roots.push(expectedRoot);
      if (expectedRoot !== root) throw new Error("wrong root");
      return alphaReads++ === 0 ? "alpha contents" : alphaReads === 2 ? late : "fresh alpha";
    },
    subscribe: (listener: typeof change) => ((change = listener), () => undefined),
    onConnectionChange: (listener: typeof connection) => ((connection = listener), () => undefined),
    connectionState: async () => state("ready", 1, "/repos/alpha"),
    platformDiagnostics: async () => {
      reconnects++;
      await reconnect;
      connection(state("connecting", 2, root));
      connection(state("ready", 2, root));
      return {};
    },
  } as unknown as Host;
  function Probe() {
    const connection = useHostConnection();
    const file = useFileContentQuery("same.md");
    return <p>{`${connection.status}:${file.data ?? "loading"}`}</p>;
  }
  // prettier-ignore
  render(<HostProvider host={host}><Probe /></HostProvider>);
  expect(await screen.findByText("ready:alpha contents")).toBeTruthy();
  act(() => change({ collection: "files" }));
  await waitFor(() => expect(roots.filter((value) => value === root)).toHaveLength(2));
  act(() => connection(state("disconnected", 1, root)));
  expect(await screen.findByText("disconnected:alpha contents")).toBeTruthy();
  resume();
  expect(await screen.findByText("ready:fresh alpha")).toBeTruthy();
  finishOld("stale alpha");
  await new Promise((resolve) => setTimeout(resolve));
  expect(screen.getByText("ready:fresh alpha")).toBeTruthy();
  expect(roots.every((value) => value === root)).toBe(true);
  expect(reconnects).toBe(1);
});

it("does not retry a manual service stop and accepts the later explicit-start connection", async () => {
  let connection!: (state: HostConnectionState) => void;
  let reconnects = 0;
  const host = {
    project: async () => null,
    subscribe: () => () => undefined,
    onConnectionChange: (listener: typeof connection) => {
      connection = listener;
      return () => undefined;
    },
    connectionState: async () => state("ready", 1, "/repos/alpha"),
    platformDiagnostics: async () => {
      reconnects++;
      throw new Error("must not retry a manual stop");
    },
  } as unknown as Host;
  function Probe() {
    return <p>{useHostConnection().status}</p>;
  }
  render(
    <HostProvider host={host}>
      <Probe />
    </HostProvider>,
  );
  await screen.findByText("ready");
  await act(async () => {
    connection({ ...state("disconnected", 1, "/repos/alpha"), retryable: false });
  });
  expect(screen.getByText("disconnected")).toBeTruthy();
  expect(reconnects).toBe(0);
  act(() => {
    connection(state("connecting", 2, "/repos/alpha"));
    connection(state("ready", 2, "/repos/alpha"));
  });
  expect(await screen.findByText("ready")).toBeTruthy();
  expect(reconnects).toBe(0);
});
