import { describe, expect, test } from "vitest"

import { exportCsv, toCsv } from "../../src/entry/files.ts"
import { backoffice, signal } from "../fixtures.ts"
import { denied } from "../decisions.ts"

describe("CSV export", () => {
  test("escapes quotes, separators and formula starts", () => {
    const csv = toCsv(
      [{ name: 'Acme "Labs", S.L.', note: "=SUM(A1)", tags: ["a", "b"] }],
      [
        { key: "name", label: "Nombre" },
        { key: "note", label: "Nota" },
        { key: "tags", label: "Tags" },
      ],
    )
    expect(csv).toBe('Nombre,Nota,Tags\r\n"Acme ""Labs"", S.L.",\'=SUM(A1),"a, b"')
  })

  test("reads every page of the query, and refuses over the limit", async () => {
    const { customers } = backoffice({ count: 40 })
    const csv = await exportCsv(
      customers,
      { filter: {}, sort: [] },
      { columns: [{ key: "email", label: "Email" }], context: { signal: signal() }, pageSize: 15 },
      () => "too many",
    )
    expect(csv).toEqual(expect.any(String))
    expect(String(csv).split("\r\n")).toHaveLength(41)
    const small = { ...customers, exportLimit: 10 }
    const refused = await exportCsv(
      small,
      { filter: {}, sort: [] },
      { columns: [{ key: "email", label: "Email" }], context: { signal: signal() } },
      (total, limit) => `${String(total)} rows exceed the ${String(limit)}-row limit`,
    )
    expect(refused).toEqual(denied("40 rows exceed the 10-row limit"))
  })
})
