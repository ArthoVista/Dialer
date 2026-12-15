import ExcelJS from "exceljs";

import { AppError } from "@/lib/errors";

export interface ParsedSheet {
  headers: string[];
  rows: Array<{ rowNumber: number; values: string[] }>;
  delimiter?: string;
}

export const MAX_IMPORT_ROWS = 3000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export function parseCsv(text: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          value += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        value += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(value);
      value = "";
    } else if (char === "\n") {
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else if (char !== "\r") {
      value += char;
    }
  }

  row.push(value);
  rows.push(row);

  return rows;
}

function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const candidates = [",", ";", "\t"];

  let best = ",";
  let bestCount = -1;

  for (const candidate of candidates) {
    const count = firstLine.split(candidate).length;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }

  return best;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";

  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }

  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("result" in value) return cellText((value as { result: unknown }).result);
    if ("richText" in value) {
      const rich = (value as { richText: Array<{ text: string }> }).richText;
      return rich.map((part) => part.text).join("");
    }
  }

  return String(value).trim();
}

function buildSheet(matrix: string[][], delimiter?: string): ParsedSheet {
  const nonEmpty = matrix.filter((row) =>
    row.some((cell) => String(cell).trim() !== ""),
  );

  if (nonEmpty.length === 0) {
    throw new AppError("INVALID", "The file has no data.");
  }

  const headerIndex = matrix.findIndex((row) =>
    row.some((cell) => String(cell).trim() !== ""),
  );
  const rawHeaders = matrix[headerIndex] ?? [];
  const seen = new Map<string, number>();

  const headers = rawHeaders.map((header, index) => {
    let name = String(header).trim() || `Column ${index + 1}`;
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    if (count > 0) name = `${name} (${count + 1})`;
    return name;
  });

  const rows: ParsedSheet["rows"] = [];

  for (let index = headerIndex + 1; index < matrix.length; index += 1) {
    const values = matrix[index].map((cell) => String(cell ?? ""));
    if (values.every((cell) => cell.trim() === "")) continue;

    if (rows.length >= MAX_IMPORT_ROWS) {
      throw new AppError(
        "INVALID",
        `This file has more than ${MAX_IMPORT_ROWS} rows. Split it into smaller files.`,
      );
    }

    rows.push({ rowNumber: index + 1, values });
  }

  if (rows.length === 0) {
    throw new AppError("INVALID", "The file has headers but no data rows.");
  }

  return { headers, rows, delimiter };
}

export async function parseImportFile(
  fileName: string,
  buffer: Buffer,
): Promise<ParsedSheet> {
  const extension = fileName.toLowerCase().split(".").pop();

  if (extension === "xls") {
    throw new AppError(
      "INVALID",
      "Legacy .xls files are not supported. Save the workbook as .xlsx or CSV.",
    );
  }

  if (extension === "csv") {
    const text = new TextDecoder("utf-8").decode(buffer).replace(/^\uFEFF/, "");
    const delimiter = detectDelimiter(text);
    return buildSheet(parseCsv(text, delimiter), delimiter);
  }

  if (extension === "xlsx") {
    const workbook = new ExcelJS.Workbook();

    try {
      await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new AppError("INVALID", "The Excel file could not be read.");
    }

    const worksheet = workbook.worksheets[0];

    if (!worksheet) {
      throw new AppError("INVALID", "The Excel workbook has no worksheet.");
    }

    const matrix: string[][] = [];
    worksheet.eachRow({ includeEmpty: false }, (row) => {
      const values = row.values as Array<unknown>;
      matrix.push(values.slice(1).map((value) => cellText(value)));
    });

    return buildSheet(matrix);
  }

  throw new AppError("INVALID", "Upload a .csv or .xlsx file.");
}
