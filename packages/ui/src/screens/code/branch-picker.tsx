import { IconChevronDown, IconGitBranch } from "@tabler/icons-react";
import { useState } from "react";

import { PickerGroup, PickerOption, PropertyPicker } from "../../components/pickers/index.js";
import { cn } from "../../lib/cn.js";
import { msg } from "../../lib/i18n.js";
import type { CodeBranch } from "../../store.js";

export function BranchPicker({
  branches,
  selected,
  onSelect,
}: {
  branches: readonly CodeBranch[];
  selected: CodeBranch | undefined;
  onSelect: (branch: CodeBranch) => void;
}) {
  const [query, setQuery] = useState("");
  const visible = branches.filter((branch) =>
    branch.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <PropertyPicker
      label={msg("分支")}
      searchable
      onSearch={setQuery}
      empty={visible.length === 0}
      disabled={branches.length === 0}
      width={320}
      className="mx-0 h-[var(--row)] w-full flex-1 px-2"
      searchPlaceholder={msg("搜索分支…")}
      trigger={
        <>
          <IconGitBranch size={14} className="shrink-0 text-text-3" />
          <span
            title={selected?.name}
            className={cn(
              "min-w-0 flex-1 truncate font-mono text-[12px]",
              selected?.current && "font-semibold",
            )}
          >
            {selected?.name ?? msg("全部分支")}
          </span>
          {selected?.current && (
            <span className="shrink-0 whitespace-nowrap text-[10px] text-purple">
              {msg("当前")}
            </span>
          )}
          <IconChevronDown size={13} className="shrink-0 text-text-3" />
        </>
      }
      onSelect={(value) => {
        const branch = branches.find((candidate) => candidate.ref === value);
        if (branch) onSelect(branch);
      }}
    >
      {[false, true].map((remote) => {
        const entries = visible.filter((branch) => branch.remote === remote);
        return (
          entries.length > 0 && (
            <PickerGroup key={String(remote)} label={remote ? msg("远端分支") : msg("本地分支")}>
              {entries.map((branch) => (
                <PickerOption
                  key={branch.ref}
                  value={branch.ref}
                  selected={branch.ref === selected?.ref}
                  trailing={branch.current ? msg("当前") : undefined}
                >
                  <span className="min-w-0 truncate font-mono" title={branch.name}>
                    {branch.name}
                  </span>
                </PickerOption>
              ))}
            </PickerGroup>
          )
        );
      })}
    </PropertyPicker>
  );
}
