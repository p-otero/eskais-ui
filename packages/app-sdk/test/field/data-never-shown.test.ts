import { expect, test } from "vitest"
import { z } from "zod/mini"

import { defineSearch } from "../../src/entry/features.ts"
import { defineExport, ExportFormat } from "../../src/entry/files.ts"
import { AuditOutcome, auditRedacted, defineAudit, memoryAuditSink } from "../../src/entry/history.ts"
import { historyEntries } from "../../src/history/history.ts"
import { data, defineResource, Hidden, memoryService, MoneyUnits } from "../../src/index.ts"
import { isNamedTo, seenRecord } from "../../src/resource/seen-record.ts"
import { lines, money, text } from "./shown-fields.ts"

const line = { id: 1, product: "Oak", cost: 3 }
const row = { id: 7, name: "Ana", risk: "high", lines: [line], currency: "JPY", total: 1200 }
type Client = typeof row

const service = memoryService<Client, number>(z.any(), { rows: [row] })

const clients = defineResource("clients", {
  one: "Client",
  other: "Clients",
  service,
  title: (client) => client.name,
  fields: {
    id: data(z.number()),
    name: text(),
    risk: data(z.string()),
    currency: data(z.string()),
    total: money({ currencyField: "currency", units: MoneyUnits.minor }),
    lines: lines({ id: data(z.number()), product: text(), cost: data(z.number()) }),
  },
})

const background = { signal: new AbortController().signal }

test("a history leaves it out, whether the backend sends copies or changes", () => {
  const after = { ...row, name: "Eva", risk: "low", lines: [{ ...line, product: "Ash", cost: 9 }] }
  const copies = [
    { id: 2, at: 2, snapshot: after },
    { id: 1, at: 1, snapshot: row },
  ]
  const [edited] = historyEntries(clients, copies, { complete: false })
  expect(edited?.changes.map(({ path }) => path)).toEqual(["name", "lines.product"])
  const logged = [{ at: 0, changes: ["name", "risk", "lines.cost"].map((path) => ({ path, before: 1, after: 2 })) }]
  expect(historyEntries(clients, logged, { complete: true })[0]?.changes.map(({ path }) => path)).toEqual(["name"])
})

test("a change of nothing that's shown stays in the history, with who and when and no fields", () => {
  const ana = { id: "ana", name: "Ana" }
  const logged = [{ at: 5, actor: ana, changes: [{ path: "risk", before: "high", after: "low" }] }]
  expect(historyEntries(clients, logged, { complete: true })).toMatchObject([
    { at: new Date(5), actor: ana, changes: [] },
  ])
  const copies = [
    { id: 2, at: 2, actor: ana, snapshot: { ...row, risk: "low" } },
    { id: 1, at: 1, snapshot: row },
  ]
  expect(historyEntries(clients, copies, { complete: false })[0]).toMatchObject({
    at: new Date(2),
    actor: ana,
    changes: [],
  })
})

test("a line added or removed shows without it", () => {
  const copies = [
    { id: 2, at: 2, snapshot: { ...row, lines: [] } },
    { id: 1, at: 1, snapshot: row },
  ]
  const [removed] = historyEntries(clients, copies, { complete: false })
  expect(JSON.stringify(removed?.changes)).not.toContain("cost")
})

test("the audit log redacts it, and keeps the id", async () => {
  const audit = defineAudit({ sink: memoryAuditSink(), resources: [clients] })
  const { input } = await audit.record(
    {
      resource: "clients",
      operation: "update",
      input: { id: 7, name: "Ana", risk: "high" },
      outcome: AuditOutcome.done,
    },
    background,
  )
  expect(input).toEqual({ id: 7, name: "Ana", risk: auditRedacted })
})

test("an export has no column of it, and naming one says what to write", () => {
  const file = defineExport(clients, { formats: [ExportFormat.csv] })
  expect(file.columns().map(({ key }) => key)).not.toContain("risk")
  expect(() => defineExport(clients, { formats: [ExportFormat.csv], columns: ["risk"] }).columns()).toThrow(
    "nothing shows",
  )
})

test("a search's hits don't carry it", async () => {
  const { hits } = await defineSearch({ resources: [clients] }).query("ana")
  expect(hits.map((hit) => hit.title)).toEqual(["Ana"])
  expect(JSON.stringify(hits)).not.toMatch(/risk|cost/u)
})

test("an agent reads the record without it, its amounts still in the record's currency", () => {
  expect(seenRecord(clients, { ...row, internal: "note" }, undefined)).toEqual({
    id: 7,
    name: "Ana",
    total: 1200,
    lines: [{ id: 1, product: "Oak" }],
  })
  expect(seenRecord(clients, { id: 7, risk: "high", receipt: "R-1" }, undefined, { keepsUnnamed: true })).toEqual({
    id: 7,
    receipt: "R-1",
  })
  expect(["name", "risk", "lines.cost", "lines.product"].map((name) => isNamedTo(clients, name, undefined))).toEqual([
    true,
    false,
    false,
    true,
  ])
})

test("an export asks the `can` of a field that's in no column", () => {
  const guarded = defineResource("guarded-clients", {
    one: "Client",
    other: "Clients",
    service,
    title: (client) => client.name,
    fields: { id: data(z.number()), name: text(), notes: text({ column: false, can: () => Hidden }) },
  })
  const file = defineExport(guarded, { formats: [ExportFormat.csv], columns: ["name", "notes"] })
  expect(file.columns().map(({ key }) => key)).toEqual(["name"])
})
