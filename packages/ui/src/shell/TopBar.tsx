import type { ReactNode } from "react";

/**
 * Every screen's title row: name on the left and its own controls on the right.
 * Notifications have one entry in the tab bar. The title gives way before a control does; when a
 * narrow panel cannot fit the controls, the row grows instead of pushing the
 * page wider.
 */
export function TopBar({
  title,
  lead,
  right,
}: {
  title: string;
  /** Before the title: the face of the Agent the screen is a conversation with. */
  lead?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <div
      data-titlebar-row
      className="@container chrome-pad flex shrink-0 flex-wrap items-center gap-x-2.5 pr-5 [--chrome-pad:20px]"
    >
      {lead && <span className="inline-flex shrink-0 items-center">{lead}</span>}
      <h1 className="min-w-0 truncate text-[15px] font-semibold tracking-[-0.01em]" title={title}>
        {title}
      </h1>
      <span className="flex-1" />
      <div className="flex min-w-0 max-w-full shrink-0 flex-wrap items-center justify-end gap-2.5">
        {right}
      </div>
    </div>
  );
}

export { TopBar as Header };
