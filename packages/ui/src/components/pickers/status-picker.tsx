import { msg } from "../../lib/i18n.js";

import { StateDot, stateTone } from "./marks.js";
import { PickerOption, PropertyPicker, PropValue } from "./property-picker.js";

export interface StateChoice {
  value: string;
  label: string;
}

/**
 * Where a piece of work stands. The dot carries the colour, the word carries
 * the meaning; the list is the ladder its type defines, in order.
 */
export function StatusPicker({
  value,
  label,
  choices,
  onChange,
  pulse,
}: {
  value: string | undefined;
  /** How the current state reads; falls back to the matching choice. */
  label?: string | undefined;
  choices: readonly StateChoice[];
  onChange: (value: string) => void;
  /** A live run pulses. */
  pulse?: boolean;
}) {
  const current = choices.find((choice) => choice.value === value);
  const text = label ?? current?.label ?? value ?? msg("未设置");
  const face = (
    <>
      <StateDot tone={stateTone(value)} pulse={pulse} />
      <span className="min-w-0 truncate">{text}</span>
    </>
  );
  if (choices.length === 0) return <PropValue muted={!value}>{face}</PropValue>;
  return (
    <PropertyPicker label={msg("状态")} trigger={face} onSelect={onChange} width={200}>
      {choices.map((choice) => (
        <PickerOption
          key={choice.value}
          value={choice.value}
          selected={choice.value === value}
          icon={<StateDot tone={stateTone(choice.value)} />}
        >
          {choice.label}
        </PickerOption>
      ))}
    </PropertyPicker>
  );
}
