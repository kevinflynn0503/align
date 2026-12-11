import { IconAlertTriangle, IconFileText, IconTable, IconTextWrap } from "@tabler/icons-react";
import { useState } from "react";

import { cn } from "../lib/cn.js";

import { Segment } from "./primitives.js";
import { msg } from "../lib/i18n.js";

/*
 * The plain-file viewers: numbered source, a CSV that can be read as a table
 * or as its own text, and the two cheap validity checks (JSON through
 * JSON.parse, YAML through a structure scan — see `checkYaml`).
 */

/** Fields with quotes, escaped quotes and embedded newlines, as the Hosts write them. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((c) => c !== ""));
}

/** A source view whose line numbers sit in their own unselectable column. */
export function Numbered({ text, wrap = false }: { text: string; wrap?: boolean }) {
  const lines = text.replace(/\n$/, "").split("\n");
  return (
    <div className="overflow-x-auto rounded-xl bg-block py-2.5 font-mono text-[12px] leading-[1.7]">
      <div className="grid min-w-fit grid-cols-[auto_1fr]">
        {lines.map((line, i) => (
          <div key={i} className="contents">
            <span
              data-line={i + 1}
              className="select-none px-3 text-right text-text-4 tabular-nums"
            >
              {i + 1}
            </span>
            <span
              className={cn(
                "pr-4 text-text-1",
                wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre",
              )}
            >
              {line || " "}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Banner({
  tone,
  children,
}: {
  tone: "red" | "amber" | "purple";
  children: React.ReactNode;
}) {
  const tint = { red: "bg-tint-red", amber: "bg-tint-amber", purple: "bg-tint-purple" }[tone];
  const ink = { red: "text-red", amber: "text-amber", purple: "text-purple" }[tone];
  return (
    <div
      className={cn(
        "mb-3 flex items-start gap-2 rounded-xl px-3 py-2.5 text-[12.5px] leading-[1.6]",
        tint,
      )}
    >
      <IconAlertTriangle size={14} className={cn("mt-0.5 shrink-0", ink)} />
      <div className="min-w-0 flex-1 text-text-2">{children}</div>
    </div>
  );
}

/** Soft-wrap toggle above a numbered source view. */
export function SourceView({ text, defaultWrap = false }: { text: string; defaultWrap?: boolean }) {
  const [wrap, setWrap] = useState(defaultWrap);
  return (
    <>
      <div className="mb-2 flex items-center justify-end">
        <button
          type="button"
          onClick={() => setWrap((w) => !w)}
          className={cn(
            "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px]",
            wrap ? "bg-purple-bg text-purple" : "text-text-3 hover:bg-hover hover:text-text-1",
          )}
        >
          <IconTextWrap size={14} />
          {msg("自动换行")}
        </button>
      </div>
      <Numbered text={text} wrap={wrap} />
    </>
  );
}

/** CSV as a table or as its own text; the toggle is remembered per mount. */
export function CsvView({ content }: { content: string }) {
  const [view, setView] = useState<"table" | "raw">("table");
  const rows = parseCsv(content);
  const [head, ...body] = rows;
  return (
    <>
      <div className="mb-2 flex items-center gap-2">
        <span className="text-[12px] text-text-3">
          {msg("{0} 行 · {1} 列", body.length, head?.length ?? 0)}
        </span>
        <span className="flex-1" />
        <Segment
          value={view}
          onChange={setView}
          items={[
            {
              value: "table",
              label: (
                <>
                  <IconTable />
                  {msg("表格")}
                </>
              ),
            },
            {
              value: "raw",
              label: (
                <>
                  <IconFileText />
                  {msg("原文")}
                </>
              ),
            },
          ]}
        />
      </div>
      {view === "raw" ? (
        <Numbered text={content} />
      ) : rows.length === 0 ? (
        <p className="text-[12.5px] text-text-3">{msg("这个 CSV 是空的。")}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line-1">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr>
                {head?.map((c, i) => (
                  <th
                    key={i}
                    className="whitespace-nowrap border-b border-r border-line-1 bg-block px-3 py-2 text-left text-[11.5px] font-medium text-text-3 last:border-r-0"
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((r, i) => (
                <tr key={i} className="hover:bg-hover">
                  {head?.map((_, j) => (
                    <td
                      key={j}
                      className="border-b border-r border-line-1 px-3 py-2 align-top last:border-r-0"
                    >
                      {r[j] ?? ""}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
