import { IconMinus } from "@tabler/icons-react";
import type { ReactNode } from "react";

import { msg } from "../../lib/i18n.js";

import { PriorityMark, priorityLevel } from "./marks.js";
import { PickerOption, PropertyPicker } from "./property-picker.js";

const CLEAR = "\u0000clear";

/**
 * One of a fixed set of words — a table's select column: 优先级, 严重程度,
 * 复现情况, 验证结果. A priority is drawn as bars; anything else is its word.
 */
export function ChoicePicker({
  label,
  value,
  options,
  optionLabels,
  onChange,
  priority = false,
  clearable = true,
}: {
  label: string;
  value: string | undefined;
  options: readonly string[];
  optionLabels?: Readonly<Record<string, string>> | undefined;
  onChange: (value: string) => void;
  /** Draw the value with the priority bars. */
  priority?: boolean;
  clearable?: boolean;
}) {
  const word = (option: string | undefined) =>
    option ? (optionLabels?.[option] ?? option) : msg("未设置");
  const mark = (option: string | undefined): ReactNode =>
    priority ? <PriorityMark level={priorityLevel(option, options)} /> : null;
  return (
    <PropertyPicker
      label={label}
      width={200}
      trigger={
        <>
          {mark(value)}
          <span className={`min-w-0 truncate ${value ? "" : "text-text-3"}`}>{word(value)}</span>
        </>
      }
      onSelect={(picked) => onChange(picked === CLEAR ? "" : picked)}
    >
      {options.map((option) => (
        <PickerOption key={option} value={option} selected={option === value} icon={mark(option)}>
          {word(option)}
        </PickerOption>
      ))}
      {clearable && value && (
        <PickerOption value={CLEAR} icon={<IconMinus className="text-text-3" />}>
          <span className="text-text-3">{msg("清除")}</span>
        </PickerOption>
      )}
    </PropertyPicker>
  );
}
