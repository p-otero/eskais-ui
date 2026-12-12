import { describe, expect, test, vi } from "vitest"

import es from "../../locales/es.json"
import {
  AppActionRefusedError,
  createSession,
  defineExport,
  defineJob,
  defineLocale,
  ExportFormat,
  ExportOutcomeKind,
  isOneOf,
  JobState,
  memoryPreferences,
  msg,
  ResourceAction,
  restService,
  xlsxMediaType,
  type ExportJobInput,
  type ResourceService,
  type Session,
} from "../../src/index.ts"
import { isRecord, isString } from "../../src/core/guards.ts"
import { resourceHandler } from "../../src/next/server/handler.ts"
import { backoffice, CustomerStatus, type Customer } from "../fixtures.ts"

const spanish = defineLocale("es", { messages: es })

async function textOf(stream: ReadableStream<Uint8Array>) {
  return new Response(stream).text()
}

function refusalOf(error: unknown) {
  if (!(error instanceof AppActionRefusedError)) throw new Error("Expected a refusal.")
  return error.reason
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
    expect(lines.slice(1)).toEqual(active.map((row) => `${row.email},${row.status}`).toSorted())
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
    const { customers } = backoffice({ count: 30 })
    const exporter = defineExport(customers, { formats: [ExportFormat.csv], limit: 10 })
    expect(exporter.checkFormat(ExportFormat.xlsx)).toEqual({ allowed: false, reason: "this export takes csv files" })
    await expect(exporter.run({ filter: {}, sort: [] }, { format: ExportFormat.xlsx })).rejects.toThrow(
      "export isn't available: this export takes csv files.",
    )
    const tooMany = await exporter.run({ filter: {}, sort: [] }).catch(refusalOf)
    expect(tooMany).toBe("30 rows exceed this export's limit of 10")
    const session: Session = createSession({ user: { id: "u" }, can: (action) => action !== ResourceAction.export })
    expect(exporter.check({ session, notAllowed: "No puedes exportar" })).toEqual({
      allowed: false,
      reason: "No puedes exportar",
    })
    await expect(exporter.run({ filter: {}, sort: [] }, { session, notAllowed: "No puedes exportar" })).rejects.toThrow(
      "export isn't available: No puedes exportar.",
    )
  })

  test("leaves out the columns the session may not see", () => {
    const { customers } = backoffice()
    const exporter = defineExport(customers, {
      formats: [ExportFormat.csv],
      columns: ["name", { key: "email", requires: "customers.email" }],
    })
    const reader = createSession({ user: { id: "u" }, can: (operation) => operation !== "customers.email" })
    expect(exporter.columns({ session: reader }).map((column) => column.key)).toEqual(["name"])
    const keys = exporter.columns({ keys: ["email", "name", "missing"] }).map((column) => column.key)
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
    for (const run of job.runs()) job.dismiss(run.key)
  })
})

const methods = ["GET", "POST", "PATCH", "PUT", "DELETE"] as const

function wire(session?: Session) {
  const fixtures = backoffice({ count: 12 })
  const exporter = defineExport(fixtures.customers, {
    formats: [ExportFormat.csv, ExportFormat.json],
    server: true,
    pageSize: 5,
  })
  const handler = resourceHandler(fixtures.customers, {
    service: fixtures.customerService,
    export: exporter,
    ...(session ? { session: () => session } : {}),
  })
  const call = (url: string) =>
    handler.GET(new Request(new URL(url, "http://app.test")), { params: Promise.resolve({}) })
  const client: ResourceService<Customer, number> = restService<Customer, number>("/api/customers", {
    fetch: async (input, init) => {
      const method = init?.method ?? "GET"
      if (!isOneOf(methods, method)) throw new Error(`No ${method} handler.`)
      return handler[method](new Request(new URL(String(input), "http://app.test"), init), {
        params: Promise.resolve({}),
      })
    },
  })
  return { ...fixtures, exporter, call, client }
}

describe("resourceHandler with an export", () => {
  test("restService links to it, and it streams the filtered, sorted list's columns", async () => {
    const { exporter, client, customers, call, customerService } = wire()
    const bound = defineExport({ ...customers, service: client }, { formats: exporter.formats, server: true })
    const link = await bound.run(
      { filter: { status: CustomerStatus.blocked }, sort: [{ field: "email", direction: "desc" }] },
      { columns: ["email", "name"] },
    )
    expect(link).toMatchObject({
      kind: ExportOutcomeKind.link,
      url: "/api/customers?status=blocked&sort=email%2Cdesc&export=csv&columns=email%2Cname",
      mediaType: "text/csv;charset=utf-8",
    })
    if (link.kind !== ExportOutcomeKind.link) throw new Error("Expected a link.")
    expect(link.filename).toMatch(/\.csv$/u)
    const response = await call(link.url)
    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("text/csv;charset=utf-8")
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="customers-/u)
    const lines = (await response.text()).split("\r\n")
    const all = await customerService.list(
      { filter: {}, sort: [], size: 100, position: { page: 1 } },
      {
        signal: new AbortController().signal,
      },
    )
    const blocked = all.items.filter((row) => row.status === CustomerStatus.blocked)
    expect(lines[0]).toBe("Email,Nombre")
    expect(lines.slice(1)).toEqual(
      blocked
        .map((row) => row.email)
        .toSorted()
        .toReversed()
        .map((email) => `${email},${blocked.find((row) => row.email === email)?.name ?? ""}`),
    )
  })

  test("answers JSON, refuses a format, a filter it doesn't know and a session without the permission", async () => {
    const { call, customerService } = wire()
    const json = await call("/api/customers?export=json&columns=name")
    const rows: unknown = await json.json()
    const all = await customerService.list(
      { filter: {}, sort: [], size: 100, position: { page: 1 } },
      {
        signal: new AbortController().signal,
      },
    )
    expect(rows).toEqual(all.items.map((row) => ({ name: row.name })))
    const xlsx = await wire().call("/api/customers?export=xlsx")
    expect(xlsx.status).toBe(422)
    const filter = await wire().call("/api/customers?export=csv&secret=1")
    expect(filter.status).toBe(422)
    const denied = createSession({ user: { id: "u" }, can: (action) => action !== ResourceAction.export })
    expect((await wire(denied).call("/api/customers?export=csv")).status).toBe(403)
  })

  test("answers 404 without an export, and its stream reads one page at a time", async () => {
    const fixtures = backoffice({ count: 12 })
    const plain = resourceHandler(fixtures.customers, { service: fixtures.customerService })
    const missing = await plain.GET(new Request("http://app.test/api/customers?export=csv"), {
      params: Promise.resolve({}),
    })
    expect(missing.status).toBe(404)
    const list = vi.spyOn(fixtures.customerService, "list")
    const exporter = defineExport(fixtures.customers, { formats: [ExportFormat.csv], pageSize: 5 })
    const made = await exporter.stream({ filter: {}, sort: [] })
    expect(list).toHaveBeenCalledTimes(1)
    expect(made.total).toBe(12)
    expect((await textOf(made.body)).split("\r\n")).toHaveLength(13)
    expect(list).toHaveBeenCalledTimes(3)
  })
})
