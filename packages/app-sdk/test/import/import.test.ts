import { describe, expect, test } from "vitest"

import { defineImport, FileFormat, ImportMode } from "../../src/entry/files.ts"
import { invalidRowsText } from "../../src/entry/blocks.ts"
import { parseCsv } from "../../src/import/csv-parse.ts"
import { ServiceErrorKind } from "../../src/index.ts"
import { backoffice, CustomerStatus, signal } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

const file = [
  "﻿Nombre;E-mail;countryId;Estado;Notes",
  'Atlas S.L.;hola@atlas.test;34;active;"Primera línea\r\nsegunda; con ""comillas"""',
  "Bravo;no-es-email;33;active;",
  "",
  "Cielo;cielo@test.test;351;blocked;x",
].join("\r\n")

describe("parseCsv", () => {
  test("reads quotes, line breaks in cells, a BOM and the semicolon", () => {
    const table = parseCsv(file)
    expect(table.header).toEqual(["Nombre", "E-mail", "countryId", "Estado", "Notes"])
    expect(table.rows).toHaveLength(3)
    expect(table.rows[0]?.[4]).toBe('Primera línea\r\nsegunda; con "comillas"')
    expect(parseCsv("a,b\n1,2\n").rows).toEqual([["1", "2"]])
    expect(parseCsv("a\tb\n1\t2").rows).toEqual([["1", "2"]])
  })
})

describe("defineImport", () => {
  test("pairs columns by key, label and alias, and types each value", () => {
    const { customers } = backoffice()
    const importer = defineImport(customers, { match: { "E-mail": "email", Estado: "status" } })
    const table = importer.read(file)
    const mapping = importer.match(table.header)
    expect(mapping).toEqual({
      Nombre: "name",
      "E-mail": "email",
      countryId: "countryId",
      Estado: "status",
      Notes: "notes",
    })
    const records = importer.recordsOf(table, mapping)
    expect(records[0]).toMatchObject({ name: "Atlas S.L.", countryId: 34, status: CustomerStatus.active })
    expect(records[1]).not.toHaveProperty("notes")
  })

  test("checks every row with the create schema and describes the invalid ones", async () => {
    const { customers } = backoffice()
    const importer = defineImport(customers, { match: { "E-mail": "email", Estado: "status" } })
    const table = importer.read(file)
    const preview = await importer.check(importer.recordsOf(table, importer.match(table.header)))
    expect(preview.valid.map((row) => row.line)).toEqual([2, 4])
    expect(preview.invalid).toHaveLength(1)
    expect(preview.invalid[0]).toMatchObject({ line: 3, issues: [{ field: "email" }] })
    expect(invalidRowsText(preview.invalid)).toMatch(/^1 row isn't valid: row 3 \(email: /u)
    expect(importer.errorsCsv(preview.invalid, "Error", "Fila").split("\r\n")[0]).toBe(
      "Fila,name,email,countryId,status,Error",
    )
  })

  test("creates in batches with progress, and stops between batches when cancelled", async () => {
    const { customers, customerService } = backoffice({ count: 0 })
    const importer = defineImport(customers, { chunk: 2 })
    const preview = await importer.check(
      Array.from({ length: 5 }, (_, index) => ({
        name: `Row ${String(index)}`,
        email: `row${String(index)}@test.test`,
        countryId: 34,
        status: CustomerStatus.active,
      })),
    )
    const progress: number[] = []
    const summary = await importer.run(preview.valid, { signal: signal(), onProgress: (done) => progress.push(done) })
    expect(summary).toMatchObject({ total: 5, created: 5, updated: 0, failed: [], cancelled: false })
    expect(progress).toEqual([0, 2, 4, 5])
    expect(customerService.rows()).toHaveLength(5)
    const controller = new AbortController()
    const cancelled = await importer.run(preview.valid, {
      signal: controller.signal,
      onProgress: (done) => {
        if (done === 2) controller.abort()
      },
    })
    expect(cancelled).toMatchObject({ created: 2, cancelled: true })
  })

  test("upserts by a natural key, reports failed rows, and refuses a format it doesn't take", async () => {
    const { customers, customerService } = backoffice({ count: 3 })
    const existing = customerService.rows()[0]!
    const importer = defineImport(customers, { mode: ImportMode.upsert, key: "email" })
    const preview = await importer.check([
      { name: "Renamed", email: existing.email, countryId: 34, status: CustomerStatus.active },
      { name: "New one", email: "new@test.test", countryId: 34, status: CustomerStatus.active },
    ])
    const summary = await importer.run(preview.valid)
    expect(summary).toMatchObject({ created: 1, updated: 1 })
    expect(customerService.rows().find((row) => row.id === existing.id)?.name).toBe("Renamed")
    const failing = defineImport(customers, {
      run: () => Promise.reject(Object.assign(new Error("Down"), { status: 503 })),
    })
    const down = await failing.run(preview.valid, { signal: signal() })
    expect(down.failed.map((entry) => [entry.line, entry.error.kind])).toEqual([
      [2, ServiceErrorKind.server],
      [3, ServiceErrorKind.server],
    ])
    expect(importer.checkFormat(FileFormat.xlsx)).toEqual(allowed)
    expect(defineImport(customers, { formats: [FileFormat.csv] }).checkFormat(FileFormat.xlsx)).toEqual(
      denied("this import takes csv files"),
    )
    expect(importer.checkFormat(FileFormat.csv)).toEqual(allowed)
  })
})
