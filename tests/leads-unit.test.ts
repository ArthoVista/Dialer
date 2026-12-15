import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { normalizePhone } from "@/lib/leads/phone";
import { autoMapHeaders } from "@/lib/leads/import/mapping";
import { parseCsv, parseImportFile } from "@/lib/leads/import/parse";

describe("phone normalization", () => {
  it("normalizes Indian formats to one key", () => {
    expect(normalizePhone("98765 43210")).toMatchObject({
      ok: true,
      normalized: "919876543210",
      display: "+91 98765 43210",
    });
    expect(normalizePhone("+91 98765 43210")).toMatchObject({
      ok: true,
      normalized: "919876543210",
    });
    expect(normalizePhone("09876543210")).toMatchObject({
      ok: true,
      normalized: "919876543210",
    });
    expect(normalizePhone("919876543210")).toMatchObject({
      ok: true,
      normalized: "919876543210",
    });
  });

  it("keeps a different country code distinct", () => {
    const us = normalizePhone("+1 415 555 0100");
    expect(us).toMatchObject({ ok: true, normalized: "14155550100" });
    expect(us.ok && us.normalized).not.toBe("919876543210");
  });

  it("rejects empty, short and malformed numbers", () => {
    expect(normalizePhone("")).toMatchObject({ ok: false });
    expect(normalizePhone("12345")).toMatchObject({ ok: false });
    expect(normalizePhone("+91 123")).toMatchObject({ ok: false });
    expect(normalizePhone("abc")).toMatchObject({ ok: false });
  });
});

describe("CSV and column mapping", () => {
  it("parses quoted commas, escaped quotes and CRLF", () => {
    const rows = parseCsv(
      'Name,Phone,Note\r\n"Doe, Jane",9876543210,"Said ""hello"""\r\n',
    );

    expect(rows[0]).toEqual(["Name", "Phone", "Note"]);
    expect(rows[1]).toEqual(["Doe, Jane", "9876543210", 'Said "hello"']);
  });

  it("strips a BOM, detects rows and skips empty lines", async () => {
    const file = Buffer.from(
      "\uFEFFCustomer Name,Mobile,Email\nJane Doe,9876543210,jane@example.test\n\n",
      "utf8",
    );
    const sheet = await parseImportFile("leads.csv", file);
    expect(sheet.headers).toEqual(["Customer Name", "Mobile", "Email"]);
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.rows[0]?.rowNumber).toBe(2);
  });

  it("maps common header variations", () => {
    const mapping = autoMapHeaders([
      "Customer Name",
      "Mobile No",
      "Email ID",
      "Business",
      "Town",
    ]);

    expect(mapping.fullName).toBe(0);
    expect(mapping.phone).toBe(1);
    expect(mapping.email).toBe(2);
    expect(mapping.businessName).toBe(3);
    expect(mapping.city).toBe(4);
    expect(mapping.pincode).toBeNull();
  });

  it("reads an XLSX workbook and rejects .xls clearly", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Leads");
    sheet.addRow(["Full Name", "Phone", "Email"]);
    sheet.addRow(["Xlsx Person", "9876543210", "xlsx@example.test"]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

    const parsed = await parseImportFile("leads.xlsx", buffer);
    expect(parsed.rows[0]?.values).toEqual([
      "Xlsx Person",
      "9876543210",
      "xlsx@example.test",
    ]);

    await expect(
      parseImportFile("legacy.xls", Buffer.from("fake")),
    ).rejects.toMatchObject({ code: "INVALID" });
  });
});
