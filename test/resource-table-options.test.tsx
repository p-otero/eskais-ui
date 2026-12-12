import en from "@eskais/app-sdk/locales/en.json"
import {
  ActionScope,
  ColumnKind,
  dataLabelsEs,
  defineAction,
  defineLocale,
  defineResource,
  FilterKind,
  memoryRouter,
  memoryService,
  msg,
  SelectionMode,
  type Locale,
  type RouterAdapter,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { FilterSearch } from "@/components/ui/filter-search"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceTable } from "@/components/ui/resource-table"
import { createDataClient, DataProvider } from "@/components/ui/server-data"
import { ServerDataTable, ServerDataTableFilterUi, ServerDataTableFooter } from "@/components/ui/server-data-table"
import { arraySource } from "@/lib/array-source"

import { axeViolations } from "./axe"

afterEach(cleanup)

const agent = createAgent()

const row = z.object({
  id: z.number(),
  subject: z.string(),
  status: z.enum(["open", "closed"]),
  urgent: z.boolean(),
  price: z.number(),
})
type Ticket = z.infer<typeof row>

function tickets(count = 3) {
  const rows: Ticket[] = Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    subject: `Ticket ${String(index + 1)}`,
    status: index % 2 === 0 ? "open" : "closed",
    urgent: index === 0,
    price: 12 + index,
  }))
  return defineResource<Ticket>()({
    key: "tickets",
    label: { one: "Ticket", other: "Tickets" },
    schema: row,
    searchable: true,
    service: memoryService<Ticket, number>(row, { rows }),
    title: (ticket) => ticket.subject,
    columns: [{ key: "subject" }, { key: "status" }, { key: "price", as: ColumnKind.currency }],
    filters: [
      {
        key: "status",
        as: FilterKind.select,
        label: "Status",
        options: [
          { value: "open", label: "Open" },
          { value: "closed", label: "Closed" },
        ],
        allLabel: "All statuses",
      },
      { key: "urgent", as: FilterKind.checkbox, label: "Urgent only" },
    ],
  })
}

function Layer({
  children,
  router = memoryRouter("/tickets"),
  locale = "en",
  spanish = false,
}: {
  children: ReactNode
  router?: RouterAdapter
  locale?: Locale | string
  spanish?: boolean
}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} locale={locale} {...(spanish ? { labels: dataLabelsEs } : {})}>
      {children}
    </DataLayer>
  )
}

const subjects = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((tr) => within(tr).queryByText(/^Ticket \d+$/u)?.textContent)

describe("the filter bar", () => {
  test("shows every filter as a labelled control that writes the view's URL", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const router = memoryRouter("/tickets")
    const resource = tickets()
    const { container } = render(
      <Layer router={router}>
        <ResourcePage resource={resource} filterUi={ServerDataTableFilterUi.bar} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Tickets" })
    await waitFor(() => expect(subjects(table)).toHaveLength(3))
    expect(screen.getByRole("searchbox", { name: "Search tickets" })).toBeTruthy()
    expect(screen.getByText("Status", { selector: "label" })).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Status" })).toBeTruthy()
    await user.click(screen.getByRole("checkbox", { name: "Urgent only" }))
    await waitFor(() => expect(router.location().search).toContain("urgent"))
    await waitFor(() => expect(subjects(table)).toEqual(["Ticket 1"]))
    expect(await axeViolations(container)).toEqual([])
  })

  test("agents set a filter by its label and the control shows it", async () => {
    const router = memoryRouter("/tickets")
    render(
      <Layer router={router}>
        <ResourceTable resource={tickets()} filterUi={ServerDataTableFilterUi.bar} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Tickets" })
    await waitFor(() => expect(subjects(table)).toHaveLength(3))
    const filters = agent.snapshot().find((item) => item.component === "server-filters")
    if (!filters) throw new Error("No filters for agents.")
    const result = await agent.act({ steps: [{ ref: filters.ref, action: "filter", args: ["Status", "Closed"] }] })
    expect(result.ok, result.error?.message).toBe(true)
    await waitFor(() => expect(router.location().search).toBe("?status=closed"))
    await waitFor(() => expect(subjects(table)).toEqual(["Ticket 2"]))
    expect(screen.getByRole("combobox", { name: "Status" }).textContent).toContain("Closed")
  })

  test("ResourceTable forwards a filter UI of its own to the table", async () => {
    render(
      <Layer>
        <ResourceTable resource={tickets()} filterToolbar={<FilterSearch placeholder="Find" />} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Tickets" })
    expect(screen.getByPlaceholderText("Find")).toBeTruthy()
    expect(screen.queryByRole("toolbar", { name: /filters/iu })).toBeNull()
  })
})

describe("the pager", () => {
  test("ResourcePage takes the footer, and one page keeps the pager with both steps off", async () => {
    render(
      <Layer>
        <ResourcePage resource={tickets()} footer={ServerDataTableFooter.page} />
      </Layer>,
    )
    expect(await screen.findByText("Page 1 of 1")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Previous page" }).getAttribute("aria-disabled")).toBe("true")
    expect(screen.getByRole("button", { name: "Next page" }).getAttribute("aria-disabled")).toBe("true")
  })

  test("an empty list shows no pager", async () => {
    render(
      <DataProvider client={createDataClient({ retryDelay: 0 })}>
        <ServerDataTable
          label="Tickets"
          source={arraySource<{ id: string }>([])}
          columns={[{ id: "id", header: "Id", cell: (ticket: { id: string }) => ticket.id }]}
          labels={{ errorTitle: "Error", retry: "Retry", emptyTitle: "No tickets" }}
        />
      </DataProvider>,
    )
    await screen.findAllByText("No tickets")
    expect(screen.queryByRole("navigation", { name: "Tickets pages" })).toBeNull()
  })
})

describe("rows", () => {
  test("each selection checkbox is named after its row, in the layer's language", async () => {
    render(
      <Layer locale="es" spanish>
        <ResourceTable resource={tickets()} selection={SelectionMode.multiple} actions={false} />
      </Layer>,
    )
    const table = await screen.findByRole("table")
    expect(await within(table).findByRole("checkbox", { name: "Seleccionar Ticket 2" })).toBeTruthy()
    expect(within(table).getByRole("checkbox", { name: "Seleccionar todas las filas de esta página" })).toBeTruthy()
  })

  test("edit={false} leaves Edit out of each row's menu, as ResourcePage form={false} does", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    render(
      <Layer>
        <ResourceTable resource={tickets()} edit={false} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Actions for Ticket 1" }))
    expect(await screen.findByRole("menuitem", { name: "Open" })).toBeTruthy()
    expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull()
    cleanup()
    render(
      <Layer>
        <ResourcePage resource={tickets()} form={false} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Actions for Ticket 1" }))
    expect(await screen.findByRole("menuitem", { name: "Open" })).toBeTruthy()
    expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull()
  })

  test("a currency column shows the column's code, or the locale's", async () => {
    const resource = tickets(1)
    render(
      <Layer locale={defineLocale("en-US", { base: en, currency: "USD" })}>
        <ResourceTable resource={resource} />
      </Layer>,
    )
    expect(await screen.findByText("$12.00")).toBeTruthy()
    cleanup()
    render(
      <Layer locale="en-US">
        <ResourceTable resource={resource} columns={["subject", { key: "price", currency: "GBP" }]} />
      </Layer>,
    )
    expect(await screen.findByText("£12.00")).toBeTruthy()
  })
})

test("a bulk action over every matching row confirms with their count", async () => {
  const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
  const resource = tickets(7)
  const locale = defineLocale("en", {
    base: en,
    messages: { tickets: { closeTitle: "Close {count, plural, one {# ticket} other {# tickets}}?" } },
  })
  const closeAll = defineAction<Ticket>({
    id: "tickets.closeAll",
    label: "Close selected",
    resource,
    scope: [ActionScope.bulk],
    confirm: { title: msg("tickets.closeTitle"), confirmLabel: "Close" },
    run: () => Promise.resolve(),
  })
  render(
    <Layer locale={locale}>
      <ResourceTable resource={resource} actions={[closeAll]} pageSize={5} />
    </Layer>,
  )
  const table = await screen.findByRole("table", { name: "Tickets" })
  await user.click(await within(table).findByRole("checkbox", { name: "Select all rows on this page" }))
  await user.click(await screen.findByRole("button", { name: /Select all 7 tickets/u }))
  await user.click(await screen.findByRole("button", { name: "Close selected" }))
  expect(await screen.findByRole("alertdialog", { name: "Close 7 tickets?" })).toBeTruthy()
})
