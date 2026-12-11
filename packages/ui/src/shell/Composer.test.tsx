import { MantineProvider } from "@mantine/core";
import { MockHost } from "@align/mock";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StoreProvider, useStore } from "../store.js";
import { Composer } from "./Composer.js";
let host: MockHost;
afterEach(() => {
  cleanup();
  host?.dispose();
});

it("keeps refused drafts, prevents repeated pending sends and supports existing void senders", async () => {
  host = new MockHost({ tickMs: 0 });
  let release!: (value: boolean) => void;
  const held = new Promise<boolean>((resolve) => {
    release = resolve;
  });
  const send = vi
    .fn()
    .mockReturnValueOnce(false)
    .mockRejectedValueOnce(new Error("send refused"))
    .mockReturnValueOnce(held)
    .mockReturnValue(undefined);
  function Input() {
    const s = useStore();
    return (
      <Composer
        agent={s.agents[0]}
        agents={s.agents}
        onAgent={() => {}}
        onSend={send}
        placeholder="Message"
        ariaLabel="Message"
      />
    );
  }
  render(
    <MantineProvider>
      <StoreProvider host={host}>
        <Input />
      </StoreProvider>
    </MantineProvider>,
  );
  const input = screen.getByRole("textbox", { name: "Message" }),
    button = screen.getByRole("button", { name: "发送" });
  fireEvent.change(input, { target: { value: "Keep this draft" } });
  fireEvent.click(button);
  expect(input).toHaveProperty("value", "Keep this draft");
  fireEvent.click(button);
  await screen.findByRole("alert");
  expect(input).toHaveProperty("value", "Keep this draft");
  fireEvent.click(button);
  expect(button).toHaveProperty("disabled", true);
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.click(button);
  expect(send).toHaveBeenCalledTimes(3);
  await act(async () => release(true));
  await waitFor(() => expect(input).toHaveProperty("value", ""));
  fireEvent.change(input, { target: { value: "A legacy sender" } });
  fireEvent.click(button);
  expect(send).toHaveBeenLastCalledWith("A legacy sender", {});
  expect(input).toHaveProperty("value", "");
});
