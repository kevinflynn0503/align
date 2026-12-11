import { act, fireEvent, render } from "@testing-library/react";
import { useRef, useState } from "react";
import { expect, it } from "vitest";

import { JumpToLatest } from "../components/message-actions.js";

import { useStickState, useStickToBottom } from "./use-stick-to-bottom.js";

/** A list that only mounts after a first step, as a screen with a setup card in front of it does. */
function Screen({ onReady }: { onReady: (open: () => void) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useStickToBottom(box);
  onReady(() => setOpen(true));
  return open ? (
    <div ref={box} data-testid="list">
      <p>first</p>
    </div>
  ) : (
    <p>setup</p>
  );
}

it("follows a list that mounts after the component did", () => {
  let open = () => {};
  const view = render(<Screen onReady={(fn) => (open = fn)} />);
  act(() => open());
  const list = view.getByTestId("list");
  Object.defineProperty(list, "scrollHeight", { configurable: true, value: 900 });
  act(() => {
    list.append(document.createElement("p"));
  });
  return new Promise<void>((done) =>
    // MutationObserver callbacks run as a microtask after the append.
    queueMicrotask(() => {
      expect(list.scrollTop).toBe(900);
      done();
    }),
  );
});

/** A scrolling list with the "jump to latest" button, the way the conversation screens wire it. */
function Jumpable() {
  const box = useRef<HTMLDivElement>(null);
  const { stick, away } = useStickState(box);
  return (
    <div>
      <div ref={box} data-testid="list">
        <p>message</p>
      </div>
      <JumpToLatest show={away} onJump={stick} />
    </div>
  );
}

it("offers a way back to the latest message once the reader has scrolled up, and takes them there", () => {
  const view = render(<Jumpable />);
  const list = view.getByTestId("list");
  Object.defineProperty(list, "scrollHeight", { configurable: true, value: 2000 });
  Object.defineProperty(list, "clientHeight", { configurable: true, value: 500 });
  expect(view.queryByRole("button", { name: "回到最新" })).toBeNull();
  act(() => {
    list.scrollTop = 200;
    list.dispatchEvent(new Event("scroll"));
  });
  fireEvent.click(view.getByRole("button", { name: "回到最新" }));
  expect(list.scrollTop).toBe(2000);
  expect(view.queryByRole("button", { name: "回到最新" })).toBeNull();
});
