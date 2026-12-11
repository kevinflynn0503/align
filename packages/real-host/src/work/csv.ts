/** Minimal RFC-4180 CSV: quoted fields, doubled quotes, CRLF tolerant. */

export function parseCsv(text: string): { header: string[]; rows: Record<string, string>[] } {
  const lines = splitRecords(text.replace(/^\uFEFF/, ""));
  if (lines.length === 0) return { header: [], rows: [] };
  const header = parseRecord(lines[0]!);
  const rows = lines.slice(1).map((line) => {
    const cells = parseRecord(line);
    const row: Record<string, string> = {};
    header.forEach((h, i) => (row[h] = cells[i] ?? ""));
    return row;
  });
  return { header, rows };
}

export function serializeCsv(
  header: readonly string[],
  rows: readonly Record<string, string>[],
): string {
  const out = [header.map(quote).join(",")];
  for (const row of rows) out.push(header.map((h) => quote(row[h] ?? "")).join(","));
  return out.join("\n") + "\n";
}

function quote(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function splitRecords(text: string): string[] {
  const records: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '"') {
      inQuotes = !inQuotes || text[i + 1] === '"';
      if (text[i + 1] === '"' && inQuotes) {
        current += '""';
        i++;
        continue;
      }
    }
    if (!inQuotes && (ch === "\n" || ch === "\r")) {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      if (current.trim().length) records.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim().length) records.push(current);
  return records;
}

function parseRecord(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = false;
      } else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      cells.push(cur);
      cur = "";
    } else cur += ch;
  }
  cells.push(cur);
  return cells;
}
