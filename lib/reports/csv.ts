import { formatDateTime } from "@/lib/format";

/**
 * CSV building for Stage 8 exports.
 * - Values are quoted when they contain comma, quote or newline.
 * - Cells starting with `= + - @ | %` get a leading apostrophe so
 *   spreadsheet apps cannot interpret them as formulas.
 */
export type CsvCell = string | number | boolean | Date | null | undefined;

const FORMULA_PREFIX = /^[=+@|%-]/;

export function csvEscape(value: CsvCell): string {
  if (value === null || value === undefined) return "";
  let text: string;
  if (value instanceof Date) {
    text = formatDateTime(value);
  } else if (typeof value === "boolean") {
    text = value ? "Yes" : "No";
  } else {
    text = String(value);
  }
  if (FORMULA_PREFIX.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(headers: string[], rows: CsvCell[][]): string {
  const lines = [headers.map(csvEscape).join(",")];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(","));
  }
  // BOM helps Excel open UTF-8 files with Indian names correctly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export const MAX_EXPORT_ROWS = 10_000;
