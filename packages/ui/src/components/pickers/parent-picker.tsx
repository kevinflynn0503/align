import { useState } from "react";

import { msg } from "../../lib/i18n.js";
import { NodeMark } from "../primitives.js";

import { PickerOption, PropertyPicker, PropValue } from "./property-picker.js";

export interface ParentChoice {
  id: string;
  title: string;
  /** How deep it sits in the tree; the list indents by it. */
  depth: number;
  /** The kind of work it is, as the type names it. */
  kind?: string | undefined;
}

/**
 * Where a piece of work hangs. The list is the tree, indented, limited to the
 * places the definition allows this kind of work to go; the value is the
 * immediate parent, with the whole path in its tooltip.
 */
export function ParentPicker({
  value,
  path,
  choices,
  onChange,
}: {
  /** The current parent's id, or null at the top. */
  value: string | null;
  /** The ancestors' titles, root first, for the tooltip. */
  path: readonly string[];
  choices: readonly ParentChoice[];
  onChange: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const current = choices.find((choice) => choice.id === value);
  const title = current?.title ?? path.at(-1) ?? msg("顶层");
  const face = (
    <>
      <NodeMark title={title} size={16} />
      <span className="min-w-0 truncate">{title}</span>
    </>
  );
  if (choices.length === 0)
    return (
      <PropValue muted={!value} title={path.join(" / ")}>
        {face}
      </PropValue>
    );
  const q = query.trim().toLowerCase();
  const shown = q ? choices.filter((choice) => choice.title.toLowerCase().includes(q)) : choices;
  return (
    <PropertyPicker
      label={msg("上级")}
      trigger={face}
      className={path.length ? undefined : "text-text-3"}
      searchable
      searchPlaceholder={msg("搜索上级…")}
      onSearch={setQuery}
      onSelect={onChange}
      width={288}
      empty={shown.length === 0}
    >
      {shown.map((choice) => (
        <PickerOption
          key={choice.id}
          value={choice.id}
          selected={choice.id === value}
          icon={
            <span style={{ paddingLeft: q ? 0 : choice.depth * 12 }} className="inline-flex">
              <NodeMark title={choice.title} size={16} />
            </span>
          }
          trailing={choice.kind}
        >
          {choice.title}
        </PickerOption>
      ))}
    </PropertyPicker>
  );
}
