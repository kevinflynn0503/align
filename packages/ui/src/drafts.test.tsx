import { MockHost } from "@align/mock";
import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Workbench } from "./index.js";
import { setCoordinatorPaneOpen } from "./lib/conversation-panes.js";
import { StoreProvider, draftKeys, useStore } from "./store.js";
import { theme } from "./theme.js";

/*
 * Unsent text belongs to one conversation (flow-audit 7.12): what the sidebar
 * leaves in the coordinator's box must not turn up in a channel's box or in
 * the guide's, and must still be there after a reload of the window.
 */

let host: MockHost;
beforeEach(() => setCoordinatorPaneOpen(false));
afterEach(() => {
  cleanup();
  host?.dispose();
});

async function boot() {
  host = new MockHost({ tickMs: 0, seeded: true });
  render(<Workbench host={host} />);
  return within(await screen.findByRole("complementary", { name: "项目导航" }));
}

async function startChannelByTalking(sidebar: ReturnType<typeof within>) {
  fireEvent.click(sidebar.getAllByRole("button", { name: "新建" })[0]!);
  fireEvent.click(await screen.findByRole("menuitem", { name: /^通过对话新建频道/ }));
  const pane = within(await screen.findByRole("complementary", { name: "总负责对话" }));
  const box = (await pane.findByRole("textbox")) as HTMLTextAreaElement;
  await waitFor(() => expect(box.value).toBe("新建一个频道："));
}

describe("drafts per conversation", () => {
  it("a draft left for the coordinator stays out of a channel's composer and returns with the project", async () => {
    localStorage.clear();
    const sidebar = await boot();
    await startChannelByTalking(sidebar);

    fireEvent.click(sidebar.getByRole("button", { name: "# 桌面外壳" }));
    const channelBox = (await screen.findByPlaceholderText(/说点什么/)) as HTMLTextAreaElement;
    expect(channelBox.value).toBe("");

    fireEvent.click(sidebar.getByRole("button", { name: "Align" }));
    const back = (await screen.findAllByRole("textbox")).filter(
      (el): el is HTMLTextAreaElement => (el as HTMLTextAreaElement).value === "新建一个频道：",
    );
    expect(back.length).toBeGreaterThan(0);
  });

  it("is kept per window across a reload", async () => {
    localStorage.clear();
    const sidebar = await boot();
    await startChannelByTalking(sidebar);
    cleanup();
    host.dispose();

    await boot();
    expect(
      (await screen.findAllByRole("textbox")).some(
        (el) => (el as HTMLTextAreaElement).value === "新建一个频道：",
      ),
    ).toBe(true);
  });

  it("is not what the guide's composer starts with, and the guide's own text moves on when it ends", async () => {
    localStorage.clear();
    host = new MockHost({ tickMs: 0, seeded: true });
    let store!: ReturnType<typeof useStore>;
    const Probe = () => {
      store = useStore();
      return <p>{store.windowMode}</p>;
    };
    render(
      <MantineProvider theme={theme}>
        <StoreProvider host={host}>
          <Probe />
        </StoreProvider>
      </MantineProvider>,
    );
    await waitFor(() => expect(store.project).not.toBeNull());
    const project = store.project!.id;
    act(() => store.setDraft(draftKeys.coordinator(project), "给总负责的话"));
    await waitFor(() => expect(store.chatDraft).toBe("给总负责的话"));

    await act(() => store.restartOnboarding());
    await waitFor(() => expect(store.windowMode).toBe("guide"));
    expect(store.chatDraft).toBe("");
    act(() => store.setChatDraft("先读一遍仓库"));
    await waitFor(() => expect(store.chatDraft).toBe("先读一遍仓库"));

    await act(() => store.finishOnboarding());
    await waitFor(() => expect(store.windowMode).toBe("workbench"));
    expect(store.chatDraft).toBe("先读一遍仓库");
  });
});
