import { MantineProvider } from "@mantine/core";
import { IconPlus, IconTrash } from "@tabler/icons-react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { theme } from "../theme.js";
import { IconButton } from "./primitives.js";
import { RowAction, RowMenu } from "./row-actions.js";

/*
 * An icon with no words has to say what it does when the pointer rests on it
 * (flow-audit 7.6). The three pieces every list builds its icon buttons from
 * are checked here once, so no list has to.
 */

const shown = (ui: React.ReactElement) =>
  render(<MantineProvider theme={theme}>{ui}</MantineProvider>);

const pieces: [string, React.ReactElement][] = [
  [
    "刷新",
    <IconButton key="a" label="刷新" onClick={() => {}}>
      <IconPlus />
    </IconButton>,
  ],
  ["删除批注", <RowAction key="b" label="删除批注" icon={<IconTrash />} onClick={() => {}} />],
  [
    "更多操作",
    <RowMenu key="c" label="更多操作">
      {null}
    </RowMenu>,
  ],
];

describe("icon-only buttons", () => {
  it.each(pieces)("%s names itself in a tooltip when the pointer rests on it", async (name, ui) => {
    const user = userEvent.setup();
    shown(ui);
    expect(screen.queryByRole("tooltip")).toBeNull();
    await user.hover(screen.getByRole("button", { name }));
    expect((await screen.findByRole("tooltip")).textContent).toBe(name);
  });
});
