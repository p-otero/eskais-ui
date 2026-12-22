import { describe, expect, test } from "vitest"

import { exportXlsx, readXlsx } from "../../src/entry/files.ts"
import { backoffice, signal } from "../fixtures.ts"
import { denied } from "../decisions.ts"

describe("xlsx export", () => {
  test("reads every page of the query into a workbook with the columns' labels, and refuses over the limit", async () => {
    const { customers, customerService } = backoffice({ count: 40 })
    const columns = [
      { key: "email", label: "Correo" },
      { key: "countryId", label: "País", value: (row: { countryId: number }) => row.countryId },
    ]
    const blob = await exportXlsx(
      customers,
      { filter: {}, sort: [] },
      { columns, context: { signal: signal() }, pageSize: 15, sheet: "Clientes" },
      () => "too many",
    )
    if (!(blob instanceof Blob)) throw new Error(blob.reason)
    const book = await readXlsx(blob)
    expect(book.sheets).toEqual(["Clientes"])
    const table = book.table()
    expect(table.header).toEqual(["Correo", "País"])
    expect(table.rows).toHaveLength(40)
    const first = customerService.rows()[0]!
    expect(table.rows[0]).toEqual([first.email, String(first.countryId)])
    const refused = await exportXlsx(
      { ...customers, exportLimit: 10 },
      { filter: {}, sort: [] },
      { columns, context: { signal: signal() } },
      (total, limit) => `${String(total)} rows exceed the ${String(limit)}-row limit`,
    )
    expect(refused).toEqual(denied("40 rows exceed the 10-row limit"))
  })
})
