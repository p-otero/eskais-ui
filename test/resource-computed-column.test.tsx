import {
  createSession,
  defineApp,
  defineResource,
  FormStage,
  Hidden,
  memoryRouter,
  memoryService,
  MoneyUnits,
  type CanContext,
  type Session,
} from "@eskais/app-sdk"
import { defineExport, ExportFormat, ExportOutcomeKind } from "@eskais/app-sdk/files"
import { openApiDocument } from "@eskais/app-sdk/openapi"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { ResourceTable } from "@/components/ui/resource-table"
import { number, data, text, money, relation } from "@/components/ui/fields"

afterEach(cleanup)

const invoice = z.object({ id: z.number(), number: z.string(), total: z.number(), paid: z.number() })
type BalanceOptions = { can?: (context: CanContext) => true | Hidden; sortable?: boolean | string }

function invoicesOf({ can = () => true, sortable = true }: BalanceOptions = {}) {
  const service = memoryService(invoice, {
    rows: [
      { id: 1, number: "F-1", total: 100, paid: 90 },
      { id: 2, number: "F-2", total: 300, paid: 0 },
      { id: 3, number: "F-3", total: 50, paid: 20 },
    ],
  })
  const invoices = defineResource("computed-invoices", {
    one: "Invoice",
    other: "Invoices",
    service,
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text(),
      total: money({ required: true, units: MoneyUnits.major, currency: "EUR" }),
      balance: number({ label: "Balance", sortable, can, computed: true }),
      paid: number({ required: true, column: false }),
    },
    computed: { balance: (row) => row.total - row.paid },
  })
  return { invoices, service }
}

const Table = ({ resource }: { resource: ReturnType<typeof invoicesOf>["invoices"] }) => (
  <DataLayer client={new QueryClient({ defaultOptions: { queries: { retry: false } } })} router={memoryRouter("/")}>
    <ResourceTable resource={resource} rowActions={false} />
  </DataLayer>
)

async function csvOf(invoices: ReturnType<typeof invoicesOf>["invoices"], session?: Session) {
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:invoices" }))
  const outcome = await defineExport(invoices, { formats: [ExportFormat.csv] }).run(
    { filter: {}, sort: [] },
    { session },
  )
  if (outcome.kind !== ExportOutcomeKind.file) throw new Error("No file.")
  return (await outcome.file.text()).replace("\uFEFF", "").trim()
}

const numbersShown = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map(
      (row) =>
        within(row)
          .getAllByRole("cell")
          .map((cell) => cell.textContent)[0],
    )

const seen = ({ has }: CanContext) => has("invoices.balance") || Hidden

describe("a computed column", () => {
  test("shows a value from the loaded row and sorts the loaded page, never asking the server", async () => {
    const { invoices, service } = invoicesOf()
    const list = vi.spyOn(service, "list")
    render(<Table resource={invoices} />)
    expect(await screen.findByText("300")).toBeTruthy()
    const asked = list.mock.calls.length
    const person = userEvent.setup({ delay: null })
    await person.click(screen.getByRole("button", { name: "Sort by Balance" }))
    expect(numbersShown()).toEqual(["F-1", "F-3", "F-2"])
    await person.click(screen.getByRole("button", { name: "Sort by Balance" }))
    expect(numbersShown()).toEqual(["F-2", "F-3", "F-1"])
    expect(list.mock.calls.length).toBe(asked)
  })

  test("is no field of the backend: its column has no server sort, and OpenAPI offers no parameter for it", () => {
    const { invoices } = invoicesOf()
    const balance = invoices.columns().find((column) => column.key === "balance")
    expect(balance?.sortField).toBeUndefined()
    expect(balance?.value?.({ id: 9, number: "F-9", total: 10, paid: 4 })).toBe(6)
    const document = JSON.stringify(openApiDocument(defineApp({ resources: [invoices] })))
    expect(document).not.toContain("balance")
  })

  test("goes where it's written, in the list, the record, the forms' absence and the file", async () => {
    const { invoices } = invoicesOf()
    expect(invoices.columns().map((column) => column.key)).toEqual(["number", "total", "balance"])
    expect(invoices.recordColumns().map((column) => column.key)).toEqual(["number", "total", "balance", "paid"])
    for (const stage of [FormStage.create, FormStage.edit])
      expect(invoices.formFields(stage).map((field) => field.key)).toEqual(["number", "total", "paid"])
    expect(invoices.properties().map((property) => property.key)).toEqual(["id", "number", "total", "paid"])
    expect(await csvOf(invoices)).toBe("Number,Total,Balance\r\nF-1,100,10\r\nF-2,300,300\r\nF-3,50,30")
  })

  test("hides from who can't see it, as any other", async () => {
    const { invoices } = invoicesOf({ can: seen })
    const [clerk, manager] = [[], ["invoices.balance"]].map((permissions) =>
      createSession({ user: { id: "u", name: "U", permissions } }),
    )
    expect(await csvOf(invoices, clerk)).not.toContain("Balance")
    expect(await csvOf(invoices, manager)).toContain("Balance")
    render(<Table resource={invoices} />)
    expect(await screen.findByText("F-1")).toBeTruthy()
    expect(screen.queryByText("Balance")).toBeNull()
  })

  test("sorts only when it says so, and asks the server by the name it gives", async () => {
    const still = invoicesOf({ sortable: false })
    render(<Table resource={still.invoices} />)
    expect(await screen.findByText("Balance")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Sort by Balance" })).toBeNull()
    cleanup()
    const { invoices, service } = invoicesOf({ sortable: "paid" })
    const list = vi.spyOn(service, "list")
    render(<Table resource={invoices} />)
    await userEvent.setup({ delay: null }).click(await screen.findByRole("button", { name: "Sort by Balance" }))
    await waitFor(() => expect(list.mock.lastCall?.[0].sort).toEqual([{ field: "paid", direction: "asc" }]))
    await waitFor(() => expect(numbersShown()).toEqual(["F-2", "F-3", "F-1"]))
  })
})

const makeDeals = (optional?: true, person: { column: false | { optional: true } } = { column: false }) => {
  const people = defineResource("computed-people", {
    one: "Person",
    other: "People",
    service: memoryService({ rows: [{ id: 7, name: "Ana", city: "Vigo" }] }),
    title: (row) => row.name,
    fields: { id: number(), name: text({ required: true }), city: text({ required: true }) },
  })
  const read = vi.spyOn(people.service, "getMany")
  const deals = defineResource("computed-deals", {
    one: "Deal",
    other: "Deals",
    service: memoryService({ rows: [{ id: 1, name: "First", person_id: 7 }] }),
    title: (row) => row.name,
    fields: {
      id: number(),
      name: text({ required: true }),
      person_id: relation(() => people, { show: "name", load: true, required: true, ...person }),
      city: text({ label: "City", computed: true, ...(optional ? { column: { optional } } : {}) }),
    },
    computed: { city: (row) => row.person?.city ?? "nobody" },
  })
  return { deals, people, read }
}
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })

describe("a computed column over a record read apart", () => {
  test("asks for it, though no column shows the relation, in the table and in a file", async () => {
    const { deals } = makeDeals()
    render(
      <DataLayer client={client()} router={memoryRouter("/")}>
        <ResourceTable resource={deals} rowActions={false} />
      </DataLayer>,
    )
    expect(await screen.findByText("Vigo")).toBeTruthy()
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:deals" }))
    const outcome = await defineExport(deals, { formats: [ExportFormat.csv] }).run({ filter: {}, sort: [] }, {})
    if (outcome.kind !== ExportOutcomeKind.file) throw new Error("No file.")
    expect(await outcome.file.text()).toContain("Vigo")
  })

  test("reads nothing while it isn't shown", async () => {
    const { deals, read } = makeDeals(true)
    render(
      <DataLayer client={client()} router={memoryRouter("/")}>
        <ResourceTable resource={deals} rowActions={false} />
      </DataLayer>,
    )
    expect(await screen.findByText("First")).toBeTruthy()
    expect(read).not.toHaveBeenCalled()
  })

  test("a hidden column of a relation reads nothing either, until it's shown", async () => {
    const { deals, read } = makeDeals(true, { column: { optional: true } })
    render(
      <DataLayer client={client()} router={memoryRouter("/")}>
        <ResourceTable resource={deals} rowActions={false} />
      </DataLayer>,
    )
    expect(await screen.findByText("First")).toBeTruthy()
    expect(read).not.toHaveBeenCalled()
  })

  test("a display that reads the row asks for it while it's shown", async () => {
    const { people } = makeDeals()
    const visits = defineResource("displayed-visits", {
      one: "Visit",
      other: "Visits",
      service: memoryService({ rows: [{ id: 1, name: "First", person_id: 7 }] }),
      title: (row) => row.name,
      fields: {
        id: number(),
        name: text({
          required: true,
          display: (name, row: { person?: { city: string } | undefined }) => `${name} in ${row.person?.city ?? "?"}`,
        }),
        person_id: relation(() => people, { show: "name", load: true, required: true, column: false }),
      },
    })
    render(
      <DataLayer client={client()} router={memoryRouter("/")}>
        <ResourceTable resource={visits} rowActions={false} />
      </DataLayer>,
    )
    expect(await screen.findByText("First in Vigo")).toBeTruthy()
  })
})
