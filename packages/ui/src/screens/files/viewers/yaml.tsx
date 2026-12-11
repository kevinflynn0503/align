import { Banner, Numbered } from "../../../components/csv-table.js";
import { msg } from "../../../lib/i18n.js";

export const YAML_EXT = new Set(["yaml", "yml"]);

interface Flaw {
  line: number;
  column: number;
  message: string;
}

/**
 * Not a YAML parser — the renderer has no `yaml` dependency. Three mistakes a
 * hand-edited file makes: a tab in the indentation, a key repeated at the same
 * indent inside one block, and quotes that never close. Everything else passes.
 */
export function checkYaml(text: string): Flaw | null {
  const stack: { indent: number; keys: Set<string> }[] = [];
  const lines = text.split("\n");
  let block: number | null = null;
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = i + 1;
    const body = raw.trimStart();
    const indent = raw.length - body.length;
    if (!body || body.startsWith("#") || body === "---" || body === "...") continue;
    // the inside of a `key: |` literal block is free text, not structure
    if (block !== null && indent > block) continue;
    block = null;
    const tab = /^[ ]*\t/.exec(raw);
    if (tab)
      return { line, column: tab[0].length, message: msg("缩进里有制表符，YAML 只接受空格") };
    let quote: string | null = null;
    let opened = 0;
    for (let c = 0; c < body.length; c++) {
      const ch = body[c]!;
      if (quote) {
        if (ch === "\\") c++;
        else if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        opened = c;
      } else if (ch === "#" && body[c - 1] === " ") break;
    }
    if (quote)
      return { line, column: indent + opened + 1, message: msg("引号 {0} 没有闭合", quote) };
    if (/:\s*[|>][-+\d]*\s*$/.test(body)) block = indent;
    const key = /^([\w.-]+)\s*:(\s|$)/.exec(body)?.[1];
    if (!key) continue;
    while (stack.length && stack[stack.length - 1]!.indent > indent) stack.pop();
    const top = stack[stack.length - 1];
    if (!top || top.indent < indent) stack.push({ indent, keys: new Set([key]) });
    else if (top.keys.has(key))
      return { line, column: indent + 1, message: msg("键「{0}」在同一层出现了两次", key) };
    else top.keys.add(key);
  }
  return null;
}

/** A clipped file is only part of the structure, so the check is skipped rather than guessed at. */
export function YamlViewer({ text, clipped }: { text: string; clipped: boolean }) {
  const flaw = clipped ? null : checkYaml(text);
  return (
    <>
      {flaw && (
        <Banner tone="red">
          {msg("第 {0} 行第 {1} 列：{2}", flaw.line, flaw.column, flaw.message)}
          <p className="mt-0.5 text-[11.5px] text-text-3">
            {msg("只做结构体检（制表符缩进、同层重复键、未闭合引号），不是完整的 YAML 解析。")}
          </p>
        </Banner>
      )}
      <Numbered text={text} />
    </>
  );
}
