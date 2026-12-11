import { useRef, useState, type ReactNode } from "react";

import { msg } from "../lib/i18n.js";

import { Revealer, RowActions, RowMenu } from "./row-actions.js";

/** The name of a row, edited where it stands: Enter or leaving keeps it, Escape drops it. */
export function InlineRename({
  value,
  label,
  onCommit,
  onCancel,
  acceptUnchanged = false,
}: {
  value: string;
  label: string;
  /** Keeping the suggested name as it is counts as an answer (naming something new). */
  acceptUnchanged?: boolean;
  onCommit: (title: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const settled = useRef(false);
  const settle = (keep: boolean) => {
    if (settled.current) return;
    settled.current = true;
    const next = draft.trim();
    if (keep && next && (acceptUnchanged || next !== value)) onCommit(next);
    else onCancel();
  };
  return (
    <input
      autoFocus
      aria-label={label}
      value={draft}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={() => settle(true)}
      onKeyDown={(event) => {
        if (event.key === "Enter") settle(true);
        else if (event.key === "Escape") settle(false);
      }}
      className="h-(--row) w-full min-w-0 truncate rounded-lg border border-line-2 bg-panel px-2 text-[12.5px] text-text-1 outline-none"
    />
  );
}

/**
 * A list row that can be renamed in place and has a menu of further actions
 * (the "…" on hover or focus, the same menu on right-click). The row itself is
 * `children`; it keeps `pr-8` free at its end for the menu.
 */
export function ManagedRow({
  name,
  renaming,
  onRename,
  onCancelRename,
  menu,
  children,
}: {
  /** What the row is called, for the menu's accessible name. */
  name: string;
  renaming: boolean;
  onRename: (title: string) => void;
  onCancelRename: () => void;
  /** `Menu.Item`s of the row. */
  menu: ReactNode;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  if (renaming)
    return (
      <InlineRename
        value={name}
        label={msg("重命名 {0}", name)}
        onCommit={onRename}
        onCancel={onCancelRename}
      />
    );
  return (
    <Revealer
      className="relative"
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOpened(true);
      }}
    >
      {children}
      <RowActions label={msg("{0} 的操作", name)}>
        <RowMenu
          label={msg("{0} 的选项", name)}
          width={180}
          opened={opened}
          onOpenedChange={setOpened}
        >
          {menu}
        </RowMenu>
      </RowActions>
    </Revealer>
  );
}
