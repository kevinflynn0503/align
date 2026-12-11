import { Banner, Numbered } from "../../../components/csv-table.js";
import { msg } from "../../../lib/i18n.js";

/** Pretty-printed when it parses; shown as written with the parser's complaint when it does not. */
export function JsonViewer({ text }: { text: string }) {
  let pretty = text;
  let error: string | null = null;
  try {
    pretty = JSON.stringify(JSON.parse(text), null, 2);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  return (
    <>
      {error && <Banner tone="red">{msg("JSON 解析失败：{0}", error)}</Banner>}
      <Numbered text={pretty} />
    </>
  );
}
