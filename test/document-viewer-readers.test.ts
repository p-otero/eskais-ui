import { readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { kindFromName, loadDocument, nameFromDisposition, sniffKind } from "@/components/ui/document-viewer-source"
import { parseCsv, readCsvBook } from "@/lib/sheet-csv"
import { readSheetBook, SheetReadError } from "@/lib/sheet-reader"

const fixture = (name: string) => {
  const buffer = readFileSync(`test/fixtures/document-viewer/${name}`)
  return new Uint8Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength))
}
const text = (value: string) => new TextEncoder().encode(value)

test("csv: finds the delimiter, keeps quoted cells, line breaks inside quotes and blank rows", () => {
  expect(parseCsv('name;note\n"Ada";"says ""hi"";\nthere"\n\nGrace;ok\n').rows).toEqual([
    ["name", "note"],
    ["Ada", 'says "hi";\nthere'],
    [""],
    ["Grace", "ok"],
  ])
  expect(parseCsv("a\tb\r\n1\t2").rows).toEqual([
    ["a", "b"],
    ["1", "2"],
  ])
  expect(parseCsv("﻿a,b\r1,2\r").rows).toEqual([
    ["a", "b"],
    ["1", "2"],
  ])
  expect(parseCsv("x|y\n1|2").columns).toBe(2)
  expect(parseCsv("only, one").rows).toEqual([["only", " one"]])
})

test("csv: reads UTF-8 and falls back to Windows-1252 for bytes that aren't", async () => {
  const utf8 = await readCsvBook(text("city\nZürich"))
  expect(utf8.grid(0).rows[1]).toEqual(["Zürich"])
  const latin = await readCsvBook(new Uint8Array([0x63, 0x0a, 0x5a, 0xfc, 0x72, 0x69, 0x63, 0x68]))
  expect(latin.grid(0).rows[1]).toEqual(["Zürich"])
})

test("xlsx: sheets by name, shared strings, numbers, dates, booleans and formula results", async () => {
  const book = await readSheetBook(fixture("book.xlsx"), "xlsx")
  expect(book.sheets).toEqual(["Revenue", "Notes"])
  expect(book.grid(0).rows).toEqual([
    ["Region", "Q1", "Closed", "Done"],
    ["North", "1250.5", "2026-03-31", "TRUE"],
    ["South", "980", "2026-04-02", "FALSE"],
    ["Total", "2230.5"],
  ])
  expect(book.grid(1).rows).toEqual([["Café crème"], ["North beat its target"]])
})

test("xls: reads the same workbook from BIFF8", async () => {
  const book = await readSheetBook(fixture("book.xls"), "xls")
  expect(book.sheets).toEqual(["Revenue", "Notes"])
  expect(book.grid(0).rows).toEqual([
    ["Region", "Q1", "Closed", "Done"],
    ["North", "1250.5", "2026-03-31", "TRUE"],
    ["South", "980", "2026-04-02", "FALSE"],
    ["Total", "2230.5"],
  ])
  expect(book.grid(1).rows[0]).toEqual(["Café crème"])
})

test("readers refuse what they can't read with a SheetReadError", async () => {
  await expect(readSheetBook(text("not a zip"), "xlsx")).rejects.toBeInstanceOf(SheetReadError)
  await expect(readSheetBook(text("not a compound file"), "xls")).rejects.toBeInstanceOf(SheetReadError)
})

test("source: magic bytes win over the name, and names and media types map to kinds", () => {
  expect(sniffKind(fixture("report.pdf"), "docx")).toBe("pdf")
  expect(sniffKind(fixture("report.docx"), "xlsx")).toBe("docx")
  expect(sniffKind(fixture("book.xlsx"), undefined)).toBe("xlsx")
  expect(sniffKind(fixture("book.xls"), "csv")).toBe("xls")
  expect(sniffKind(text("a,b"), "csv")).toBe("csv")
  expect(kindFromName("Q1 Report.PDF", undefined)).toBe("pdf")
  expect(kindFromName("data", "text/csv; charset=utf-8")).toBe("csv")
  expect(kindFromName("old.doc", undefined)).toBe("unsupported")
  expect(kindFromName("slides.ppt", undefined)).toBe("unsupported")
  expect(nameFromDisposition(`attachment; filename="a.pdf"; filename*=UTF-8''r%C3%A9sum%C3%A9.pdf`)).toBe("résumé.pdf")
  expect(nameFromDisposition("inline; filename=plain.csv")).toBe("plain.csv")
})

test("source: loads a URL through a custom fetch, with the name from the response", async () => {
  const calls: string[] = []
  const loaded = await loadDocument("/files/42", {
    fetch: async (url) => {
      calls.push(url)
      return new Response(text("a,b\n1,2"), {
        headers: { "content-type": "text/csv", "content-disposition": 'attachment; filename="sales.csv"' },
      })
    },
  })
  expect(calls).toEqual(["/files/42"])
  expect(loaded).toMatchObject({ kind: "csv", name: "sales.csv" })
  await expect(
    loadDocument("/missing.pdf", { fetch: async () => new Response("", { status: 404 }) }),
  ).rejects.toMatchObject({ status: 404 })
})

test("source: reads a Blob, a File and an ArrayBuffer", async () => {
  const file = new File([fixture("book.xlsx")], "book.xlsx")
  expect(await loadDocument(file, {})).toMatchObject({ kind: "xlsx", name: "book.xlsx" })
  const blob = new Blob([text("x,y")], { type: "text/csv" })
  expect(await loadDocument(blob, {})).toMatchObject({ kind: "csv" })
  expect(await loadDocument(fixture("report.pdf").buffer, { name: "r.pdf" })).toMatchObject({
    kind: "pdf",
    name: "r.pdf",
  })
})
