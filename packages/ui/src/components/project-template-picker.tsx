import { NativeSelect } from "@mantine/core";
import { msg } from "../lib/i18n.js";
import { useProjectTemplates } from "../store.js";

/** A preview of a packaged definition, before opening or initializing a repository. */
export function ProjectTemplatePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const query = useProjectTemplates();
  const selected = query.data?.find((template) => template.id === (value || "work-default"));
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <NativeSelect
        label={msg("项目模板")}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        data={[
          { value: "", label: msg("现有项目保留定义；新项目使用研发模板") },
          ...(query.data ?? []).map((template) => ({ value: template.id, label: template.title })),
        ]}
        disabled={!query.data}
      />
      {query.isPending && <p role="status">{msg("加载中…")}</p>}
      {query.error && (
        <p role="alert" className="text-red">
          {String(query.error)}
        </p>
      )}
      {selected && (
        <div className="text-[12px] leading-relaxed text-text-3">
          <p>{selected.description}</p>
          <p>{selected.types.join(" · ")}</p>
          <p>{selected.views.join(" · ")}</p>
          <p>{selected.collections.join(" · ")}</p>
        </div>
      )}
      <p className="text-[11.5px] leading-relaxed text-text-3">
        {msg("新项目按所选模板建立；已有项目保留原定义。")}
      </p>
    </div>
  );
}
