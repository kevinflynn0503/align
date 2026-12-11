import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Card, Chip, Empty, Row } from "./primitives.js";

/*
 * The primitives carry the visual rules for every screen, so what is asserted
 * here is what a person or a screen reader can do with them: a row that acts on
 * a click is a real button and reads out its trailing count; one that only
 * displays is not announced as a control.
 */

describe("Row", () => {
  it("acts as a button when it has a click handler and as plain content when it has not", () => {
    const open = vi.fn();
    render(
      <>
        <Row onClick={open}>打开任务</Row>
        <Row>只是一行</Row>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "打开任务" }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "只是一行" })).toBeNull();
    expect(screen.getByText("只是一行")).toBeTruthy();
  });

  it("reads the trailing count as part of the row, so a nav row names its own number", () => {
    render(
      <Row onClick={() => {}} trailing={<span>6</span>}>
        任务
      </Row>,
    );
    expect(screen.getByRole("button", { name: "任务 6" })).toBeTruthy();
  });
});

describe("Card", () => {
  it("is only a control when something happens on click", () => {
    const open = vi.fn();
    render(
      <>
        <Card onClick={open}>可点卡片</Card>
        <Card>静态卡片</Card>
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "可点卡片" }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "静态卡片" })).toBeNull();
  });
});

describe("Chip", () => {
  it("chooses the assignee it stands for", () => {
    const choose = vi.fn();
    render(
      <Chip chevron onClick={choose}>
        Bob
      </Chip>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Bob" }));
    expect(choose).toHaveBeenCalledTimes(1);
  });
});

describe("Empty", () => {
  it("offers exactly one way out of the empty state", () => {
    const create = vi.fn();
    render(<Empty action={<button onClick={create}>新建节点</button>}>这个仓库还没有工作树</Empty>);
    expect(screen.getByText("这个仓库还没有工作树")).toBeTruthy();
    const actions = screen.getAllByRole("button");
    expect(actions).toHaveLength(1);
    fireEvent.click(actions[0]!);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
