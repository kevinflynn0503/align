import { MantineProvider } from "@mantine/core";
import { MockHost } from "@align/mock";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { StoreProvider } from "../../store.js";
import { theme } from "../../theme.js";
import { AgentHistoryList } from "./sessions.js";

/* A conversation is put away, not deleted: it leaves the history and comes back from 已归档. */

it("archives a conversation out of the history and restores it from the archived list", async () => {
  localStorage.clear();
  const host = new MockHost({ tickMs: 0 });
  const root = (await host.project())!.repoRoot;
  const agent = (await host.agents()).find((a) => !a.archived)!;
  const saved = await host.saveConversation(
    {
      id: "q-archive",
      title: "归档测试",
      draft: "",
      agentId: agent.id,
      workId: null,
      sources: [],
    },
    null,
    root,
  );
  const run = await host.sendConversation(
    { id: "q-archive", requestId: "r-archive", expectedRevision: saved.revision, text: "你好" },
    root,
  );
  await waitFor(async () =>
    expect((await host.runs()).find((r) => r.id === run.id)?.outcome).not.toBe("running"),
  );
  const view = render(
    <MantineProvider theme={theme}>
      <StoreProvider host={host}>
        <AgentHistoryList id={agent.id} controls />
      </StoreProvider>
    </MantineProvider>,
  );
  try {
    const history = () => screen.getByRole("region", { name: "运行" });
    await within(history()).findByRole("button", { name: /^问题会话/ });
    fireEvent.click(await within(history()).findByRole("button", { name: "归档" }));
    await waitFor(() =>
      expect(within(history()).queryByRole("button", { name: /^问题会话/ })).toBeNull(),
    );
    expect(
      (await host.listConversations(root)).find((v) => v.conversation.id === "q-archive")
        ?.conversation.archived,
    ).toBe(true);

    fireEvent.click(await screen.findByRole("button", { name: "已归档 (1)" }));
    const archived = () => screen.getByRole("region", { name: "已归档" });
    await within(archived()).findByRole("button", { name: /^问题会话/ });
    fireEvent.click(within(archived()).getByRole("button", { name: "恢复" }));
    await within(history()).findByRole("button", { name: /^问题会话/ });
    expect(screen.queryByRole("region", { name: "已归档" })).toBeNull();
  } finally {
    view.unmount();
    host.dispose();
  }
});
