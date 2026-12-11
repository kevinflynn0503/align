import { IconGitBranch } from "@tabler/icons-react";

import { msg } from "../../lib/i18n.js";
import { useStore } from "../../store.js";
import {
  ChoicePicker,
  OwnerPicker,
  ParentPicker,
  PickerOption,
  PropertyPicker,
  PropList,
  PropRow,
  PropSection,
  PropValue,
  StatusPicker,
} from "../pickers/index.js";
import { DatePicker } from "../pickers/date-picker.js";
import { NodeMark } from "../primitives.js";

import type { Work, WorkActions } from "./use-work.js";

/**
 * The column beside the body: every fact about the work that is not its text,
 * one row each, and every row is also the control that changes it.
 */
export function WorkProperties({
  work,
  actions,
  changed,
  onChangeView,
}: {
  work: Work;
  actions: WorkActions;
  /** Files the latest run changed, or null when there is nothing to review. */
  changed: number | null;
  onChangeView: () => void;
}) {
  const s = useStore();
  const t = work.task;
  const from = t?.fromRecord;
  const path = work.crumbs.map((crumb) => crumb.title);
  return (
    <aside
      aria-label={msg("属性")}
      className="flex w-[280px] shrink-0 flex-col overflow-y-auto border-l border-line-1 px-5 py-5"
    >
      <PropSection title={msg("属性")}>
        <PropList>
          {(work.state.choices.length > 0 || work.state.value) && (
            <PropRow label={msg("状态")}>
              <StatusPicker
                value={work.state.value}
                label={work.state.label}
                choices={work.state.choices}
                onChange={actions.setState}
                pulse={work.state.live}
              />
            </PropRow>
          )}
          <PropRow label={msg("负责人")}>
            <OwnerPicker
              assignment={work.owner.assignment}
              agent={work.owner.agent}
              label={work.owner.label}
              inherited={work.owner.inherited}
              inheritedAssignment={work.owner.inheritedAssignment}
              agents={s.agents}
              runtimes={s.runtimes}
              onChange={actions.setOwner}
            />
          </PropRow>
          <PropRow label={msg("类型")}>
            {work.typeChoices.length > 1 ? (
              <PropertyPicker
                label={msg("类型")}
                width={200}
                trigger={<span className="min-w-0 truncate">{work.type.label}</span>}
                onSelect={actions.setType}
              >
                {work.typeChoices.map((choice) => (
                  <PickerOption
                    key={choice.value}
                    value={choice.value}
                    selected={choice.value === work.type.id}
                    icon={<NodeMark title={choice.label} size={14} />}
                  >
                    {choice.label}
                  </PickerOption>
                ))}
              </PropertyPicker>
            ) : (
              <PropValue>{work.type.label}</PropValue>
            )}
          </PropRow>
          {work.fields.map((field) => (
            <PropRow key={field.key} label={field.label}>
              {field.readOnly ? (
                <PropValue muted={!field.value} title={field.value}>
                  {field.value ? (field.optionLabels?.[field.value] ?? field.value) : msg("未设置")}
                </PropValue>
              ) : field.type === "date" ? (
                <DatePicker
                  label={field.label}
                  value={field.value}
                  onChange={(value) => actions.setField(field.key, value)}
                />
              ) : field.type === "select" ? (
                <ChoicePicker
                  label={field.label}
                  value={field.value || undefined}
                  options={field.options}
                  optionLabels={field.optionLabels}
                  priority={field.key === "priority"}
                  onChange={(value) => actions.setField(field.key, value)}
                />
              ) : (
                <InlineText
                  label={field.label}
                  value={field.value}
                  onChange={(value) => actions.setField(field.key, value)}
                />
              )}
            </PropRow>
          ))}
        </PropList>
      </PropSection>

      {(work.parentChoices.length > 0 || work.crumbs.length > 0) && (
        <PropSection title={msg("所属")}>
          <PropList>
            <PropRow label={msg("上级")}>
              <ParentPicker
                value={work.parentId}
                path={path}
                choices={work.parentChoices}
                onChange={actions.setParent}
              />
            </PropRow>
          </PropList>
        </PropSection>
      )}

      {from && (
        <PropSection title={msg("关联")}>
          <PropList>
            <PropRow label={msg("记录")}>
              <button
                type="button"
                onClick={() => s.open({ kind: "node", id: from.id })}
                className="-mx-1.5 inline-flex h-7 min-w-0 max-w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-hover"
              >
                <NodeMark title={from.title} size={16} />
                <span className="min-w-0 truncate">{from.title}</span>
              </button>
            </PropRow>
          </PropList>
        </PropSection>
      )}

      {t && (t.branch || t.runModel || changed !== null) && (
        <PropSection title={msg("执行")}>
          <PropList>
            {t.branch && (
              <PropRow label={msg("工作区")}>
                <button
                  type="button"
                  onClick={() => s.openTerminal(t.id)}
                  title={`${t.branch} — ${msg("在终端打开工作区")}`}
                  className="-mx-1.5 inline-flex h-7 min-w-0 max-w-full items-center gap-1.5 rounded-md px-1.5 font-mono text-[11.5px] text-text-2 hover:bg-hover hover:text-text-1"
                >
                  <IconGitBranch size={13} className="shrink-0 text-text-3" />
                  <span className="min-w-0 truncate">{t.branch}</span>
                </button>
              </PropRow>
            )}
            {changed !== null && (
              <PropRow label={msg("改动")}>
                <button
                  type="button"
                  onClick={onChangeView}
                  className="-mx-1.5 inline-flex h-7 min-w-0 max-w-full items-center rounded-md px-1.5 text-left hover:bg-hover"
                >
                  <span className="min-w-0 truncate">{msg("{0} 个文件", changed)}</span>
                </button>
              </PropRow>
            )}
            {t.runModel && (
              <PropRow label={msg("模型")}>
                <PropValue title={t.runModel}>
                  <span className="min-w-0 truncate font-mono text-[11.5px]">{t.runModel}</span>
                  {t.runEffort && <span className="shrink-0 text-text-3">{t.runEffort}</span>}
                </PropValue>
              </PropRow>
            )}
          </PropList>
        </PropSection>
      )}

      {(work.created || work.updated) && (
        <PropSection title={msg("详情")}>
          <PropList>
            {work.created && (
              <PropRow label={msg("创建")}>
                <PropValue muted>
                  <span className="min-w-0 truncate tabular-nums">
                    {work.creator ? `${work.creator} · ${work.created}` : work.created}
                  </span>
                </PropValue>
              </PropRow>
            )}
            {work.updated && (
              <PropRow label={msg("更新")}>
                <PropValue muted>
                  <span className="min-w-0 truncate tabular-nums">{work.updated}</span>
                </PropValue>
              </PropRow>
            )}
          </PropList>
        </PropSection>
      )}
    </aside>
  );
}

/** A short text field edited where it is shown: click, type, leave. */
function InlineText({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <span
      key={value}
      role="textbox"
      aria-label={label}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      className={`-mx-1.5 inline-block h-7 min-w-0 max-w-full truncate rounded-md px-1.5 leading-7 outline-none hover:bg-hover focus:bg-hover ${
        value ? "text-text-1" : "text-text-3"
      }`}
      onFocus={(e) => {
        if (!value) e.currentTarget.textContent = "";
      }}
      onBlur={(e) => {
        const next = e.currentTarget.textContent?.trim() ?? "";
        if (next !== value) onChange(next);
        else if (!next) e.currentTarget.textContent = msg("未设置");
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
    >
      {value || msg("未设置")}
    </span>
  );
}
