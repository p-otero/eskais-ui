import { data, defineResource, memoryRouter, restService, type AnyResource, type ShownFields } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { relation, text } from "@/components/ui/fields"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceTable } from "@/components/ui/resource-table"

afterEach(cleanup)

const countries = [
  { id: 34, name: "Spain" },
  { id: 973, name: "Bahrain" },
]
const customers = [
  { id: 1, name: "Acme", countryId: 34 },
  { id: 2, name: "Globex", countryId: 973 },
  { id: 3, name: "Initech", countryId: 34 },
]

/** A backend that sends each record bare: a list's rows hold ids, and `?ids=` reads several at once. */
function backend(orders: readonly { id: number; [key: string]: unknown }[]) {
  const asked: string[] = []
  const tables: Readonly<Record<string, readonly { id: number }[]>> = { orders, customers, countries }
  const answer: typeof fetch = (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input), "http://app.test")
    asked.push(
      `${url.pathname}${url.searchParams.has("ids") ? `?ids=${url.searchParams.getAll("ids").join(",")}` : ""}`,
    )
    const [, , table = "", id] = url.pathname.split("/")
    const rows = tables[table] ?? []
    const ids = url.searchParams.getAll("ids")
    if (id !== undefined) return Promise.resolve(Response.json(rows.find((row) => String(row.id) === id)))
    if (ids.length > 0) return Promise.resolve(Response.json(rows.filter((row) => ids.includes(String(row.id)))))
    return Promise.resolve(Response.json({ items: rows, total: rows.length }))
  }
  return { asked, answer }
}

const described = (name: string, answer: typeof fetch) => ({
  one: name,
  other: name,
  service: restService<never, number>(`/api/${name}`, { fetch: answer, batch: true }),
})

function loadedOrders() {
  const { asked, answer } = backend([
    { id: 1, number: "SO-1", customerId: 1 },
    { id: 2, number: "SO-2", customerId: 2 },
    { id: 3, number: "SO-3", customerId: 3 },
    { id: 4, number: "SO-4", customerId: 1 },
  ])
  const id = data(z.number())
  const country = defineResource("second-countries", {
    ...described("countries", answer),
    title: (row) => row.name,
    fields: { id, name: text({ label: "Name" }) },
  })
  const customer = defineResource("second-customers", {
    ...described("customers", answer),
    title: (row) => row.name,
    fields: {
      id,
      name: text({ label: "Name" }),
      countryId: relation(() => country, { label: "Country", show: "name", load: true }),
    },
  })
  const orders = defineResource("second-orders", {
    ...described("orders", answer),
    title: (row) => row.number,
    fields: {
      id,
      number: text({ label: "Number" }),
      customerId: relation(() => customer, {
        label: "Customer",
        show: "name",
        load: true,
        columns: ["country.name"],
      }),
    },
  })
  return { orders, asked }
}

function carriedOrders() {
  const { asked, answer } = backend([
    { id: 1, number: "SO-1", customer: { id: 1, name: "Acme" } },
    { id: 2, number: "SO-2", customer: { id: 2, name: "Globex" } },
  ])
  const id = data(z.number())
  const country = defineResource("carried-countries", {
    ...described("countries", answer),
    title: (row) => row.name,
    fields: { id, name: text({ label: "Name" }) },
  })
  const customer = defineResource("carried-customers", {
    ...described("customers", answer),
    title: (row) => row.name,
    fields: {
      id,
      name: text({ label: "Name" }),
      countryId: relation(() => country, { label: "Country", show: "name", load: true }),
    },
  })
  const orders = defineResource("carried-orders", {
    ...described("orders", answer),
    title: (row) => row.number,
    fields: {
      id,
      number: text({ label: "Number" }),
      customer: relation(() => customer, { label: "Customer", show: "name", columns: ["country.name"] }),
    },
  })
  return { orders, asked }
}

const rowsOf = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.textContent)

function Orders<R extends AnyResource & { readonly fields: ShownFields }>({
  resource,
  columns,
  client,
}: {
  resource: R
  columns?: readonly string[]
  client: QueryClient
}) {
  return (
    <DataLayer client={client} router={memoryRouter("/")}>
      <ResourceTable resource={resource} rowActions={false} {...(columns === undefined ? {} : { columns })} />
    </DataLayer>
  )
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })

describe("a column of a related record's own relation, over REST", () => {
  test("is read in one batch per level, each record once", async () => {
    const { orders, asked } = loadedOrders()
    render(<Orders resource={orders} client={newClient()} />)
    await waitFor(() =>
      expect(rowsOf()).toEqual(["SO-1AcmeSpain", "SO-2GlobexBahrain", "SO-3InitechSpain", "SO-4AcmeSpain"]),
    )
    expect(asked).toEqual(["/api/orders", "/api/customers?ids=1,2,3", "/api/countries?ids=34,973"])
  })

  test("is read when the row carries the first record without it", async () => {
    const { orders, asked } = carriedOrders()
    render(<Orders resource={orders} client={newClient()} />)
    await waitFor(() => expect(rowsOf()).toEqual(["SO-1AcmeSpain", "SO-2GlobexBahrain"]))
    expect(asked).toEqual(["/api/orders", "/api/customers?ids=1,2", "/api/countries?ids=34,973"])
  })

  test("isn't read until the column shows, and then it is", async () => {
    const { orders, asked } = loadedOrders()
    const client = newClient()
    const { rerender } = render(<Orders resource={orders} columns={["number", "customerId"]} client={client} />)
    await waitFor(() => expect(rowsOf()[1]).toBe("SO-2Globex"))
    expect(asked.filter((path) => path.startsWith("/api/countries"))).toEqual([])
    rerender(<Orders resource={orders} columns={["number", "customerId", "customer.country.name"]} client={client} />)
    await waitFor(() => expect(rowsOf()[1]).toBe("SO-2GlobexBahrain"))
    expect(asked.filter((path) => path.startsWith("/api/customers"))).toHaveLength(1)
    expect(asked.filter((path) => path.startsWith("/api/countries"))).toEqual(["/api/countries?ids=34,973"])
  })

  test("the record's page shows it too", async () => {
    const { orders } = loadedOrders()
    render(
      <DataLayer client={newClient()} router={memoryRouter("/")}>
        <ResourceDetail resource={orders} id={2} />
      </DataLayer>,
    )
    expect(await screen.findByText("Bahrain")).toBeTruthy()
  })
})
