import { describe, expect, test } from "vitest"

import { defineImport, FileFormat, readXlsx, toXlsx, type SheetColumn } from "../../src/entry/files.ts"
import { FileReadError } from "../../src/files/bytes.ts"
import { readImportFile } from "../../src/import/xlsx.ts"
import { readZip, writeZip } from "../../src/files/zip.ts"
import { DateShape, serialDate } from "../../src/import/xlsx-read.ts"
import { backoffice, CustomerStatus } from "../fixtures.ts"
import { customersWorkbook, zipOf } from "./xlsx-fixture.ts"

const xlsxName = "clientes.xlsx"

function fileOf(bytes: Uint8Array<ArrayBuffer>, name = xlsxName, type = "") {
  return new File([bytes], name, { type })
}

describe("readXlsx", () => {
  test("reads shared strings, rich text, numbers, booleans and dates, skipping blank rows", async () => {
    const book = await readXlsx(customersWorkbook())
    expect(book.sheets).toEqual(["Clientes", "Otros"])
    const table = book.table()
    expect(table.header).toEqual(["Nombre", "E-mail", "País", "Alta", "Activo"])
    expect(table.rows).toEqual([
      ["Atlas S.L.", "hola@atlas.test", "34", "2026-03-05", "true", "1234.5"],
      ["Cielo & Co", "", "351", new Date(2026, 2, 5, 12).toISOString(), "false"],
      ["Tab\tbed", "", "59", "1900-02-28", ""],
    ])
  })

  test("chooses a sheet by name or position, with inline strings, a prefix and formulas' values", async () => {
    const book = await readXlsx(customersWorkbook())
    const other = { header: ["Código", "Total"], rows: [["<A-1>", "2"]] }
    expect(book.table("Otros")).toEqual(other)
    expect(book.table(1)).toEqual(other)
    expect(() => book.table("Nope")).toThrow(FileReadError)
  })

  test("counts the 1900 system's leap day that never was, and the 1904 system", async () => {
    expect(serialDate(1, DateShape.day)).toBe("1900-01-01")
    expect(serialDate(59, DateShape.day)).toBe("1900-02-28")
    expect(serialDate(61, DateShape.day)).toBe("1900-03-01")
    expect(serialDate(46086, DateShape.day)).toBe("2026-03-05")
    expect(serialDate(0, DateShape.day, true)).toBe("1904-01-01")
    const book = await readXlsx(customersWorkbook({ date1904: true }))
    expect(book.table().rows[0]?.[3]).toBe("2030-03-06")
  })

  test("refuses what isn't a workbook", async () => {
    await expect(readXlsx(new TextEncoder().encode("Nombre,Email\nA,b"))).rejects.toThrow(FileReadError)
    await expect(readXlsx(zipOf([{ name: "a.txt", xml: "hola" }]))).rejects.toThrow("it isn't an Excel workbook")
  })
})

describe("readImportFile and defineImport", () => {
  test("tells CSV from xlsx by name, type and bytes", async () => {
    const csv = await readImportFile(new File(["a;b\n1;2"], "x.csv", { type: "text/csv" }))
    expect(csv).toEqual({
      format: FileFormat.csv,
      table: { header: ["a", "b"], rows: [["1", "2"]] },
      sheets: [],
      sheet: undefined,
    })
    const unnamed = await readImportFile(fileOf(customersWorkbook(), "export"))
    expect(unnamed.format).toBe(FileFormat.xlsx)
    expect(unnamed.sheet).toBe("Clientes")
    await expect(readImportFile(new File(["not a zip"], "x.xlsx"))).rejects.toThrow(FileReadError)
  })

  test("imports customers from a workbook's sheet, typed like a CSV's cells", async () => {
    const { customers } = backoffice({ count: 0 })
    const importer = defineImport(customers, { match: { "E-mail": "email", País: "countryId" } })
    expect(importer.formats).toEqual([FileFormat.csv, FileFormat.xlsx])
    expect(importer.accept).toContain(".xlsx")
    const read = await importer.readFile(fileOf(customersWorkbook()))
    expect(read.sheets).toEqual(["Clientes", "Otros"])
    const mapping = importer.match(read.table.header)
    const records = importer.recordsOf(read.table, mapping)
    expect(records[0]).toMatchObject({ name: "Atlas S.L.", email: "hola@atlas.test", countryId: 34 })
    const csvOnly = defineImport(customers, { formats: [FileFormat.csv] })
    await expect(csvOnly.readFile(fileOf(customersWorkbook()))).rejects.toThrow("this import takes csv files")
    expect(csvOnly.accept).toEqual([".csv", "text/csv"])
    expect(CustomerStatus.active).toBe("active")
  })
})

type Order = { number: string; total: number; paid: boolean; placedAt: Date; note: string; tags: string[] }

describe("toXlsx", () => {
  const rows: Order[] = [
    {
      number: "PO-1",
      total: 89.5,
      paid: true,
      placedAt: new Date(2026, 2, 5),
      note: "=HYPERLINK(1)",
      tags: ["a", "b"],
    },
    { number: "PO-2 & <3>", total: 420, paid: false, placedAt: new Date(2026, 2, 5, 12), note: " padded ", tags: [] },
  ]
  const columns: SheetColumn<Order>[] = [
    { key: "number", label: "Número" },
    { key: "total", label: "Total", value: (row) => row.total },
    { key: "paid", label: "Pagado", value: (row) => row.paid },
    { key: "placedAt", label: "Fecha", value: (row) => row.placedAt },
    { key: "note", label: "Nota" },
    { key: "tags", label: "Etiquetas", format: (row) => row.tags.join(", ") },
  ]

  test("writes a workbook its reader reads back, with typed cells and text that never runs as a formula", async () => {
    const blob = await toXlsx(rows, columns, { sheet: "Pedidos: marzo" })
    expect(blob.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const book = await readXlsx(bytes)
    expect(book.sheets).toEqual(["Pedidos  marzo"])
    const table = book.table()
    expect(table.header).toEqual(["Número", "Total", "Pagado", "Fecha", "Nota", "Etiquetas"])
    expect(table.rows).toEqual([
      ["PO-1", "89.5", "true", "2026-03-05", "=HYPERLINK(1)", "a, b"],
      ["PO-2 & <3>", "420", "false", new Date(2026, 2, 5, 12).toISOString(), " padded ", ""],
    ])
    const parts = await readZip(bytes)
    const sheet = new TextDecoder().decode(parts.get("xl/worksheets/sheet1.xml"))
    expect(sheet).not.toContain("<f>")
    expect(sheet).toContain('<pane ySplit="1"')
    expect(sheet).toContain('<autoFilter ref="A1:F3"/>')
  })

  test("the zip it writes round-trips stored and deflated entries", async () => {
    const big = new TextEncoder().encode("a".repeat(5000))
    const tiny = new TextEncoder().encode("x")
    const zip = await writeZip([
      { name: "big.txt", data: big },
      { name: "ñ/tiny.txt", data: tiny },
    ])
    expect(zip.length).toBeLessThan(big.length)
    const read = await readZip(zip)
    expect([...(read.get("big.txt") ?? [])]).toEqual([...big])
    expect([...(read.get("ñ/tiny.txt") ?? [])]).toEqual([...tiny])
  })
})
