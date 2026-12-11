import { SourceView } from "../../../components/csv-table.js";

/** Anything with no viewer of its own: shown as wrapped source rather than hidden. */
export function BinaryViewer({ text }: { text: string }) {
  return <SourceView text={text} defaultWrap />;
}
