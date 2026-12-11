import { IconTrash } from "@tabler/icons-react";
import { Menu } from "@mantine/core";
import { useState, type ReactNode } from "react";

import { cn } from "../lib/cn.js";
import { msg } from "../lib/i18n.js";

import { Revealer, RowActions, RowMenu } from "./row-actions.js";

/**
 * Wraps a row that can be deleted: a "…" shows on hover or focus (see
 * `Revealer`) and the same menu opens on right-click. The row itself stays
 * whatever button it was.
 */
export function Deletable({
  name,
  deleteLabel,
  onDelete,
  className,
  dotsClassName = "right-1.5 top-1.5",
  children,
}: {
  /** What the "…" is called for assistive technology, e.g. the row's title. */
  name: string;
  deleteLabel: string;
  onDelete: () => void;
  className?: string;
  /** Where the "…" sits inside the wrapper. */
  dotsClassName?: string;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  return (
    <Revealer
      className={cn("relative", className)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOpened(true);
      }}
    >
      {children}
      <RowActions label={msg("{0} 的操作", name)} placement="free" className={dotsClassName}>
        <RowMenu
          label={msg("{0} 的选项", name)}
          width={180}
          opened={opened}
          onOpenedChange={setOpened}
        >
          <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={onDelete}>
            {deleteLabel}
          </Menu.Item>
        </RowMenu>
      </RowActions>
    </Revealer>
  );
}
