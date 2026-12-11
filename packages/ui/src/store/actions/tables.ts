import { msg } from "../../lib/i18n.js";
import { type ActionCtx, type Actions } from "../types.js";

type TableActions = Pick<
  Actions,
  "updateItem" | "addItem" | "deleteItem" | "itemToTask" | "saveTableSchema"
>;

/** Record tables: rows, the schema behind them, and turning a row into a task. */
export function tableActions({ host, data, patch, run }: ActionCtx): TableActions {
  // Navigation aliases are resolved before reaching these business operations.
  const rowOf = (tableId: string, id: string) =>
    data.tables.find((t) => t.id === tableId)?.rows.find((r) => r.id === id);

  return {
    updateItem: (list, id, p) => {
      const r = rowOf(list, id);
      if (!r) return;
      const table = data.tables.find((t) => t.id === list);
      const values = Object.fromEntries(
        Object.entries(p).filter(([key]) => !table?.columns.find((c) => c.key === key)?.readOnly),
      );
      if (Object.keys(values).length) void run(() => host.saveRow(list, { id, values }));
    },
    addItem: (list, values) => {
      const node = data.nodes.find((n) => !n.parent)?.id ?? "";
      const tableId = list;
      const defaultTitle =
        tableId === "requirements"
          ? msg("未命名需求")
          : tableId === "bugs"
            ? msg("未命名缺陷")
            : msg("未命名记录");
      // a record is a node of the tree, so it needs a title and a place from the start
      void run(() =>
        host.saveRow(tableId, {
          values: { area: node, ...values, title: values?.title?.trim() || defaultTitle },
        }),
      );
    },
    deleteItem: (list, id) => void run(() => host.deleteRow(list, id)),
    saveTableSchema: (tableId, title, columns, renames) =>
      void run(() =>
        host.saveTable({
          id: tableId,
          title,
          columns: columns.map((c) => ({ ...c })),
          ...(renames ? { renames } : {}),
        }),
      ),
    itemToTask: (list, id) =>
      void run(async () => {
        const t = await host.rowToTask(list, id);
        patch({ panel: { kind: "task", id: t.id, tab: "detail" } });
      }, msg("已转为任务")),
  };
}
