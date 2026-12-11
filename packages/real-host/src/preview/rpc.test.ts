import type { Host, PreviewSession } from "@align/contracts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { RpcClient } from "../platform/rpc/client.js";
import { RpcServer } from "../platform/rpc/server.js";

it("carries preview capabilities and close receipts over the authenticated RPC channel", async () => {
  const dir = await mkdtemp(join(tmpdir(), "align-preview-rpc-"));
  const socket = join(dir, "host.sock");
  const opened: PreviewSession = {
    id: "preview-id",
    channel: "public-channel",
    url: "http://127.0.0.1:1234/preview/preview-id/index.html",
    status: "ready",
    source: {
      resourceId: "page",
      title: "Page",
      path: "demo/index.html",
      kind: "html",
      binding: {
        mode: "project",
        service: "loopback",
        repoRoot: "/repo",
        workspaceId: null,
        runId: null,
        workId: null,
        openedAt: "2026-09-12T00:00:00.000Z",
        version: {
          kind: "working-tree",
          branch: "main",
          head: "head",
          tree: "tree",
          state: "state",
          dirtyPaths: [],
        },
      },
    },
    permissions: {
      scripts: true,
      projectFiles: "entry-directory",
      network: "external-subresources-blocked",
      navigation: "local-or-exit",
      managementBridge: "blocked",
    },
  };
  const host = {
    subscribe: () => () => undefined,
    openPreview: async (input: { resourceId: string }, root: string) => ({
      ...opened,
      source: { ...opened.source, resourceId: input.resourceId, title: root },
    }),
    previewStatus: async (id: string) => ({ id, status: "ready" as const, checkedAt: "now" }),
    closePreview: async (id: string) => ({ id, status: "closed" as const }),
  } as unknown as Host;
  const server = new RpcServer(() => host, { socketPath: socket, token: "secret" });
  await server.listen();
  const client = await RpcClient.connect(socket, "secret", "preview-test");
  try {
    expect(
      (await client.openPreview({ resourceId: "page", source: { kind: "project" } }, "/repo"))
        .source,
    ).toMatchObject({
      resourceId: "page",
      title: "/repo",
    });
    expect(await client.previewStatus("preview-id", "/repo")).toMatchObject({ status: "ready" });
    expect(await client.closePreview("preview-id", "/repo")).toEqual({
      id: "preview-id",
      status: "closed",
    });
  } finally {
    client.close();
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
