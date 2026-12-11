import { CsvView } from "../../../components/csv-table.js";

export function CsvViewer({ text }: { text: string }) {
  return <CsvView content={text} />;
}
