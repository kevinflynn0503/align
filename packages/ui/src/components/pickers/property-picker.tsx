import { Combobox, useCombobox } from "@mantine/core";
import { IconCheck } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";

import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";

/*
 * The one way a property is changed anywhere in the product: the value itself
 * is the control. It reads as text with an avatar, a dot or an icon; hovering
 * it shows a soft background; clicking it opens a list right there. No border,
 * no field, no separate edit form. Every list puts the tick in a fixed slot on
 * the left, so a chosen row and an unchosen row keep their text aligned.
 */

const TRIGGER =
  "inline-flex h-7 min-w-0 max-w-full items-center gap-2 rounded-md px-1.5 -mx-1.5 text-left text-[12.5px] text-text-1 transition-colors hover:bg-hover data-[expanded=true]:bg-hover disabled:cursor-default disabled:hover:bg-transparent";

export function PropertyPicker({
  label,
  trigger,
  children,
  onSelect,
  searchable = false,
  searchPlaceholder,
  onSearch,
  width = 248,
  disabled,
  footer,
  empty,
  className,
  withinPortal = true,
}: {
  /** What the property is called, read to a screen reader ahead of its value. */
  label: string;
  /** How the current value looks: avatar and name, dot and state, bars and level. */
  trigger: ReactNode;
  children: ReactNode;
  onSelect: (value: string) => void;
  searchable?: boolean | undefined;
  searchPlaceholder?: string | undefined;
  onSearch?: ((query: string) => void) | undefined;
  width?: number | undefined;
  disabled?: boolean | undefined;
  /** Below the options and outside arrow-key navigation: a hint or a secondary action. */
  footer?: ReactNode;
  /** Shown instead of the options when a search leaves nothing. */
  empty?: boolean | undefined;
  className?: string | undefined;
  /** Keep the options inside the enclosing dialog's focus/visibility boundary when needed. */
  withinPortal?: boolean | undefined;
}) {
  const [query, setQuery] = useState("");
  const combobox = useCombobox({
    onDropdownClose: () => {
      combobox.resetSelectedOption();
      setQuery("");
      onSearch?.("");
    },
    onDropdownOpen: () => {
      if (searchable) combobox.focusSearchInput();
      combobox.updateSelectedOptionIndex("active");
    },
  });
  return (
    <Combobox
      store={combobox}
      width={width}
      position="bottom-start"
      withinPortal={withinPortal}
      onOptionSubmit={(value) => {
        onSelect(value);
        combobox.closeDropdown();
      }}
      classNames={{
        dropdown: "rounded-lg border border-line-2 bg-panel p-0",
        option:
          "flex h-8 items-center gap-2 rounded-md px-2 text-[12.5px] text-text-1 data-[combobox-selected]:bg-hover data-[combobox-disabled]:opacity-50",
        search:
          "h-8 border-0 border-b border-line-1 bg-transparent px-3 text-[12.5px] focus:border-line-1",
        groupLabel: "px-2 pb-1 pt-2 text-[11px] font-medium text-text-3",
        empty: "px-2 py-3 text-center text-[12.5px] text-text-3",
      }}
    >
      <Combobox.Target targetType="button">
        <button
          type="button"
          disabled={disabled}
          data-expanded={combobox.dropdownOpened}
          onClick={() => combobox.toggleDropdown()}
          className={cn(TRIGGER, className)}
        >
          <span className="sr-only">{label}：</span>
          {trigger}
        </button>
      </Combobox.Target>
      <Combobox.Dropdown>
        {searchable && (
          <Combobox.Search
            value={query}
            aria-label={msg("搜索 {0}", label)}
            placeholder={searchPlaceholder ?? msg("搜索…")}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              onSearch?.(event.currentTarget.value);
              combobox.updateSelectedOptionIndex();
            }}
          />
        )}
        <Combobox.Options className="max-h-72 overflow-y-auto p-1">
          {empty ? <Combobox.Empty>{msg("没有匹配项")}</Combobox.Empty> : children}
        </Combobox.Options>
        {footer && <div className="border-t border-line-1 p-1">{footer}</div>}
      </Combobox.Dropdown>
    </Combobox>
  );
}

/** One choice: the tick slot, an avatar or icon, the name, and a quiet note at the right. */
export function PickerOption({
  value,
  selected = false,
  disabled,
  icon,
  trailing,
  children,
}: {
  value: string;
  selected?: boolean | undefined;
  disabled?: boolean | undefined;
  icon?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Combobox.Option value={value} active={selected} {...(disabled ? { disabled } : {})}>
      <span className="grid size-4 shrink-0 place-items-center text-text-2">
        {selected && <IconCheck size={13} stroke={2.25} />}
      </span>
      {icon && (
        <span className="inline-flex shrink-0 items-center [&_svg]:size-[14px]">{icon}</span>
      )}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {trailing && (
        <span className="shrink-0 whitespace-nowrap text-[11.5px] text-text-3">{trailing}</span>
      )}
    </Combobox.Option>
  );
}

export function PickerGroup({ label, children }: { label: string; children: ReactNode }) {
  return <Combobox.Group label={label}>{children}</Combobox.Group>;
}

/*
 * The property column of a detail: label on the left, value on the right, one
 * 28px row each. The label track sizes to the widest label of the column, so
 * a long label never runs into its value and every value starts on one line.
 */
export function PropList({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-[minmax(56px,auto)_minmax(0,1fr)] gap-x-3", className)}>
      {children}
    </dl>
  );
}

export function PropRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="flex h-7 min-w-0 items-center truncate text-[12px] text-text-3" title={label}>
        {label}
      </dt>
      <dd className="flex h-7 min-w-0 items-center text-[12.5px] text-text-1">{children}</dd>
    </>
  );
}

/** A group of rows with a small heading, the way the column is read: 属性, 关联, 执行, 详情. */
export function PropSection({
  title,
  right,
  children,
}: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mb-5 last:mb-0">
      <div className="mb-1 flex h-6 items-center gap-2">
        <h3 className="min-w-0 truncate text-[11.5px] font-medium text-text-3">{title}</h3>
        <span className="flex-1" />
        {right}
      </div>
      {children}
    </section>
  );
}

/** A value that is not a control: it reads like the others but does nothing on hover. */
export function PropValue({
  children,
  muted,
  title,
}: {
  children: ReactNode;
  muted?: boolean;
  title?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-2 truncate",
        muted && "text-text-3",
      )}
      title={title}
    >
      {children}
    </span>
  );
}
