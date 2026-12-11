import { Menu, Tooltip } from "@mantine/core";
import type { ReactNode } from "react";

import { msg } from "../lib/i18n.js";

/*
 * Every "new" entry offers what it can create before it creates anything
 * (flow-audit 7.14): a list of kinds, the usual one first and marked as the
 * default, and "through the conversation" wherever an Agent can do the work.
 * One list, two triggers: `CreateMenu` for a button on a page, and
 * `CreateChoices` for a menu that already has its own trigger (a row action).
 */

export interface CreateChoice {
  id: string;
  label: string;
  icon?: ReactNode;
  /** The kind a plain click on "new" would have made; shown with a "默认" tag. */
  isDefault?: boolean;
  onSelect: () => void;
}

/** The menu items. */
export function CreateChoices({ choices }: { choices: readonly CreateChoice[] }) {
  return (
    <>
      {choices.map((choice) => (
        <Menu.Item
          key={choice.id}
          leftSection={choice.icon}
          {...(choice.isDefault
            ? {
                rightSection: (
                  <span className="shrink-0 whitespace-nowrap text-[11px] text-text-4">
                    {msg("默认")}
                  </span>
                ),
              }
            : {})}
          onClick={choice.onSelect}
        >
          {choice.label}
        </Menu.Item>
      ))}
    </>
  );
}

/** A trigger of the caller's own (a Button) with the kinds under it. */
export function CreateMenu({
  trigger,
  tooltip,
  choices,
  width = 220,
}: {
  trigger: ReactNode;
  /** For an icon-only trigger: what it is called. */
  tooltip?: string;
  choices: readonly CreateChoice[];
  width?: number;
}) {
  return (
    <Menu position="bottom-end" width={width} offset={6}>
      {tooltip ? (
        <Tooltip label={tooltip}>
          <Menu.Target>{trigger}</Menu.Target>
        </Tooltip>
      ) : (
        <Menu.Target>{trigger}</Menu.Target>
      )}
      <Menu.Dropdown>
        <CreateChoices choices={choices} />
      </Menu.Dropdown>
    </Menu>
  );
}
