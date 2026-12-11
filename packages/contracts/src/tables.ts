import type { Table, TableColumn, TaskStatus } from "./objects.js";

/**
 * Columns every record table carries (docs/product/29 §3.3). Both Hosts build
 * their default tables from these and reject nothing else: a table may add
 * columns of its own after them.
 */
export const baseTableColumns: readonly TableColumn[] = [
  { key: "title", label: "标题", type: "text" },
  { key: "status", label: "状态", type: "status" },
  { key: "area", label: "所属", type: "area" },
  { key: "assignee", label: "负责人", type: "agent" },
  { key: "desc", label: "描述", type: "text" },
  { key: "task", label: "任务", type: "task" },
];

/** `columns` with any missing base column put in front, so the invariant survives hand-edited files. */
/**
 * Apply a schema change to a table: base columns are pinned, renamed keys carry
 * their cells over, dropped columns lose theirs, new columns start empty.
 */
export function reshapeTable(
  table: Table,
  input: {
    title: string;
    columns: readonly TableColumn[];
    renames?: { readonly [oldKey: string]: string };
  },
): Table {
  const renames = input.renames ?? {};
  const columns = withBaseColumns(
    input.columns.filter((c) => c.key.trim()).map((c) => ({ ...c, key: c.key.trim() })),
  );
  const rows = table.rows.map((r) => {
    const moved: Record<string, string> = {};
    for (const [k, v] of Object.entries(r.values)) moved[renames[k] ?? k] = v;
    return { ...r, values: normalizeRowValues(columns, moved) };
  });
  return { ...table, id: table.id, title: input.title.trim() || table.title, columns, rows };
}

export function withBaseColumns(columns: readonly TableColumn[]): TableColumn[] {
  const missing = baseTableColumns.filter((b) => !columns.some((c) => c.key === b.key));
  return [...missing, ...columns];
}

/** The two tables a project starts with: 需求 and 缺陷, empty. */
export function defaultTables(): Table[] {
  return [
    {
      id: "requirements",
      title: "需求",
      columns: [
        ...baseTableColumns,
        {
          key: "source",
          label: "来源",
          type: "select",
          options: ["销售", "产品", "内部", "用户反馈"],
        },
        { key: "priority", label: "优先级", type: "select", options: ["高", "中", "低"] },
      ],
      rows: [],
    },
    {
      id: "bugs",
      title: "缺陷",
      columns: [
        ...baseTableColumns,
        { key: "severity", label: "严重度", type: "select", options: ["P0", "P1", "P2", "P3"] },
        { key: "reporter", label: "报告人", type: "text" },
      ],
      rows: [],
    },
  ];
}

/** `R` for requirements, `B` for bugs, otherwise the upper-cased table id. */
export function rowIdPrefix(tableId: string): string {
  if (tableId === "requirements") return "R";
  if (tableId === "bugs") return "B";
  return tableId.replace(/[^a-z0-9]/gi, "").toUpperCase() || "ROW";
}

/** `<PREFIX>-<n>` with `n` one above the highest number still present, so a gap left by a deleted row is not refilled. */
export function nextRowId(table: Pick<Table, "id" | "rows">): string {
  const prefix = rowIdPrefix(table.id);
  const pattern = new RegExp(`^${prefix}-(\\d+)$`);
  let max = 0;
  for (const row of table.rows) {
    const match = pattern.exec(row.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}-${max + 1}`;
}

const STATUS_WORDS: readonly TaskStatus[] = ["todo", "running", "waiting", "review", "done"];

/**
 * Shape cell values to the table's columns: every column present, unknown
 * keys dropped, an empty or foreign `status` becomes `todo`.
 */
export function normalizeRowValues(
  columns: readonly TableColumn[],
  values: { readonly [key: string]: string },
): { readonly [key: string]: string } {
  const out: Record<string, string> = {};
  for (const column of columns) {
    const value = values[column.key] ?? "";
    out[column.key] =
      column.type === "status" && !STATUS_WORDS.includes(value as TaskStatus) ? "todo" : value;
  }
  return out;
}
