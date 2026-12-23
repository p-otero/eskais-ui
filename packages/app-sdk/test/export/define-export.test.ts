import { describe, expect, test, vi } from "vitest"

import es from "../../locales/es.json"
import {
  ActionRefusedError,
  createSession,
  defineLocale,
  Hidden,
  msg,
  restService,
  type ResourceService,
} from "../../src/index.ts"
import { defineExport, ExportFormat, ExportOutcomeKind, type ExportJobInput } from "../../src/entry/files.ts"
import { defineJob, JobState } from "../../src/entry/live.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"
import { xlsxMediaType } from "../../src/files/media-type.ts"
import { isRecord, isString } from "../../src/core/guards.ts"
import { backoffice, CustomerStatus, type Customer } from "../fixtures.ts"
import { denied } from "../decisions.ts"

const Permission = { customersExport: "customers.export", customersEmail: "customers.email" } as const

const spanish = defineLocale("es", { messages: es })

async function textOf(stream: ReadableStream<Uint8Array>) {
  return new Response(stream).text()
}

function refusalOf(error: unknown) {
  if (!(error instanceof ActionRefusedError)) throw new Error("Expected a refusal.")
  return error.decision.reason
}

describe("defineExport", () => {
  test("writes the view's filter, sort and shown columns as CSV, with headers from the catalog", async () => {
    const { customers, customerService } = backoffice({ count: 30 })
    const exporter = defineExport(customers, { formats: [ExportFormat.csv, ExportFormat.json] })
    const progress = vi.fn()
    const outcome = await exporter.run(
      { filter: { status: CustomerStatus.active }, sort: [{ field: "email", direction: "asc" }] },
      { columns: ["email", "status"], onProgress: progress, locale: spanish },
    )
    if (outcome.kind !== ExportOutcomeKind.file) throw new Error("Expected a file.")
    const lines = (await outcome.file.text()).split("\r\n")
    const active = (
      await customerService.list(
        { filter: {}, sort: [], size: 100, position: { page: 1 } },
        {
          signal: new AbortController().signal,
        },
      )
    ).items.filter((row) => row.status === CustomerStatus.active)
    expect(lines[0]).toBe("Correo electrónico,Estado")
    expect(lines).toHaveLength(active.length + 1)
    expect(lines.slice(1)).toEqual(active.map((row) => `${row.email},Active`).toSorted())
    expect(outcome.mediaType).toBe("text/csv;charset=utf-8")
    expect(outcome.filename).toMatch(/^customers-\d{4}-\d{2}-\d{2}\.csv$/u)
    expect(outcome.rows).toBe(active.length)
    expect(progress).toHaveBeenLastCalledWith(active.length, active.length)
  })

  test("writes JSON by column key with typed values, and Excel as a workbook", async () => {
    const { customers } = backoffice({ count: 3 })
    const exporter = defineExport(customers, {
      formats: [ExportFormat.json, ExportFormat.xlsx],
      columns: ["name", { key: "id", label: msg("fields.id"), value: (row: Customer) => row.id * 10 }],
      filename: ({ format, date }) => `clientes ${date}.${format}`,
    })
    const json = await exporter.run({ filter: {}, sort: [] })
    if (json.kind !== ExportOutcomeKind.file) throw new Error("Expected a file.")
    const rows: unknown = JSON.parse(await json.file.text())
    expect(rows).toMatchObject([{ id: 10 }, { id: 20 }, { id: 30 }])
    expect(Array.isArray(rows) && rows.every((row) => isRecord(row) && isString(row.name))).toBe(true)
    const sheet = await exporter.run({ filter: {}, sort: [] }, { format: ExportFormat.xlsx })
    if (sheet.kind !== ExportOutcomeKind.file) throw new Error("Expected a file.")
    expect(sheet.mediaType).toBe(xlsxMediaType)
    expect(sheet.filename).toMatch(/^clientes \d{4}-\d{2}-\d{2}\.xlsx$/u)
    const bytes = new Uint8Array(await sheet.file.arrayBuffer())
    expect(Array.from(bytes.subarray(0, 2))).toEqual([0x50, 0x4b])
  })

  test("refuses a format it doesn't write, the export permission and more rows than its limit", async () => {
    const { customers } = backoffice({
      count: 30,
      can: { export: ({ has }) => has(Permission.customersExport) },
    })
    const exporter = defineExport(customers, { formats: [ExportFormat.csv], limit: 10 })
    const exporting = { session: createSession({ user: { id: "u" }, permissions: [Permission.customersExport] }) }
    expect(exporter.checkFormat(ExportFormat.xlsx)).toEqual(denied("this export takes csv files"))
    await expect(exporter.run({ filter: {}, sort: [] }, { ...exporting, format: ExportFormat.xlsx })).rejects.toThrow(
      "export isn't available: this export takes csv files.",
    )
    const tooMany = await exporter.run({ filter: {}, sort: [] }, exporting).catch(refusalOf)
    expect(tooMany).toBe("30 rows exceed this export's limit of 10")
    const session = createSession({ user: { id: "u" } })
    expect(exporter.check({ session, notAllowed: "No puedes exportar" })).toEqual(denied("No puedes exportar"))
    await expect(exporter.run({ filter: {}, sort: [] }, { session, notAllowed: "No puedes exportar" })).rejects.toThrow(
      "export isn't available: No puedes exportar.",
    )
  })

  test("leaves out the columns the session may not see", () => {
    const { customers } = backoffice()
    const exporter = defineExport(customers, {
      formats: [ExportFormat.csv],
      columns: ["name", { key: "email", can: ({ has }) => has(Permission.customersEmail) || Hidden }],
    })
    const reader = createSession({ user: { id: "u" } })
    expect(exporter.columns({ session: reader }).map((column) => column.key)).toEqual(["name"])
    const writer = createSession({ user: { id: "w" }, permissions: [Permission.customersEmail] })
    const keys = exporter.columns({ keys: ["email", "name", "missing"], session: writer }).map((column) => column.key)
    expect(keys).toEqual(["email", "name"])
  })

  test("starts the background job past `over` rows, with what the server needs to make the same file", async () => {
    const { customers } = backoffice({ count: 30 })
    const start = vi.fn((_input: ExportJobInput<Record<string, unknown>>) => Promise.resolve("job-1"))
    const job = defineJob<ExportJobInput<Record<string, unknown>>, unknown>({
      id: "customers.export",
      start,
      status: () => Promise.resolve({ state: JobState.running }),
      store: memoryPreferences(),
    })
    const exporter = defineExport(customers, {
      formats: [ExportFormat.csv],
      background: { job, over: 20 },
    })
    const outcome = await exporter.run({ filter: {}, search: "", sort: [] }, { columns: ["email"], locale: spanish })
    expect(outcome).toMatchObject({ kind: ExportOutcomeKind.job, id: "customers.export:job-1" })
    expect(outcome.kind === ExportOutcomeKind.job && outcome.run !== undefined).toBe(true)
    expect(start.mock.calls[0]?.[0].filename).toMatch(/^customers-.*\.csv$/u)
    expect(start.mock.calls[0]?.[0]).toMatchObject({
      export: "customers.export",
      resource: "customers",
      format: ExportFormat.csv,
      query: { filter: {}, search: "", sort: [] },
      columns: ["email"],
      locale: "es",
    })
    const small = await defineExport(customers, { formats: [ExportFormat.csv], background: { job, over: 100 } }).run({
      filter: {},
      sort: [],
    })
    expect(small.kind).toBe(ExportOutcomeKind.file)
    for (const run of job.getSnapshot().runs) job.dismiss(run.key)
  })
})

describe("an export the backend makes", () => {
  test("restService reads the list's export with the view's filter and sort, the format, the columns and its headers", async () => {
    const { customers } = backoffice({ count: 12 })
    const fetched = vi.fn<typeof fetch>(() =>
      Promise.resolve(new Response("email\r\na@b.c", { headers: { "content-type": "text/csv" } })),
    )
    const service: ResourceService<Customer, number> = restService<Customer, number>("/api/customers", {
      fetch: fetched,
      headers: () => ({ "x-office": "north" }),
    })
    const bound = defineExport({ ...customers, service }, { formats: [ExportFormat.csv], server: true })
    const made = await bound.run(
      { filter: { status: CustomerStatus.blocked }, sort: [{ field: "email", direction: "desc" }] },
      { columns: ["email", "name"] },
    )
    if (made.kind !== ExportOutcomeKind.file) throw new Error("Expected the file.")
    expect(await made.file.text()).toBe("email\r\na@b.c")
    expect(made.filename).toMatch(/\.csv$/u)
    const [url, init] = fetched.mock.lastCall!
    expect(url).toBe("/api/customers?status=blocked&sort=email%2Cdesc&export=csv&columns=email%2Cname")
    expect(new Headers(init?.headers).get("x-office")).toBe("north")
    expect(new Headers(init?.headers).get("accept")).toBe("text/csv;charset=utf-8")
  })

  test("an error the backend answers rejects with its reason instead of reading as the file", async () => {
    const { customers } = backoffice({ count: 12 })
    const refused = { detail: "Only managers export." }
    const service = restService<Customer, number>("/api/customers", {
      fetch: () =>
        Promise.resolve(
          Response.json(refused, { status: 403, headers: { "content-type": "application/problem+json" } }),
        ),
    })
    const bound = defineExport({ ...customers, service }, { formats: [ExportFormat.csv], server: true })
    await expect(bound.run({ filter: {}, sort: [] })).rejects.toMatchObject({ error: { kind: "forbidden" } })
  })

  test("its stream reads one page at a time", async () => {
    const fixtures = backoffice({ count: 12 })
    const list = vi.spyOn(fixtures.customerService, "list")
    const exporter = defineExport(fixtures.customers, { formats: [ExportFormat.csv], pageSize: 5 })
    const made = await exporter.stream({ filter: {}, sort: [] })
    expect(list).toHaveBeenCalledTimes(1)
    expect(made.total).toBe(12)
    expect((await textOf(made.body)).split("\r\n")).toHaveLength(13)
    expect(list).toHaveBeenCalledTimes(3)
  })
})
