import { defineResource, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, expect, test } from "vitest"
import { z } from "zod"

import { data, text } from "@/components/ui/fields"
import { ResourceTable } from "@/components/ui/resource-table"
import { createDataClient, DataProvider } from "@/components/ui/server-data"
import { ServerDataTable, ServerDataTableFooter } from "@/components/ui/server-data-table"
import { arraySource } from "@/lib/array-source"
import { pageStatusLabels } from "@/lib/page-source"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

type Ticket = { id: string; subject: string }

const tickets: Ticket[] = Array.from({ length: 21 }, (_, index) => ({
  id: `t${String(index + 1)}`,
  subject: `Ticket ${String(index + 1)}`,
}))

const labels = { errorTitle: "Couldn't load tickets", retry: "Try again", emptyTitle: "No tickets" }

function status() {
  return document.querySelector("[data-slot=server-data-table-footer] output")?.textContent
}

function renderTickets(footer?: ServerDataTableFooter, pageOf?: typeof pageStatusLabels.pageOf, locale?: string) {
  const client = createDataClient({ retryDelay: 0 })
  return render(
    <DataProvider client={client}>
      <ServerDataTable
        label="Tickets"
        source={arraySource(tickets)}
        columns={[{ id: "subject", header: "Subject", cell: (ticket: Ticket) => ticket.subject }]}
        pageSize={20}
        footer={footer}
        locale={locale}
        labels={pageOf ? { ...labels, pageOf } : labels}
      />
    </DataProvider>,
  )
}

test("the footer says the rows shown by default, and the page with footer=page", async () => {
  renderTickets()
  await waitFor(() => expect(status()).toBe("Showing 1–20 of 21"))
  cleanup()
  const user = userEvent.setup({ delay: null })
  renderTickets("page")
  await waitFor(() => expect(status()).toBe("Page 1 of 2"))
  await user.click(screen.getByRole("button", { name: "Next page" }))
  await waitFor(() => expect(status()).toBe("Page 2 of 2"))
})

test("pageOf takes the page's language, and says the page alone without an exact total", async () => {
  renderTickets(
    "page",
    ({ page = 1, pageCount }, locale) =>
      `Página ${String(page)}${pageCount === undefined ? "" : ` de ${String(pageCount)}`} (${String(locale)})`,
    "es",
  )
  await waitFor(() => expect(status()).toBe("Página 1 de 2 (es)"))
  expect(pageStatusLabels.pageOf({ from: 1, to: 20, total: { kind: "none" }, page: 3 }, "en")).toBe("Page 3")
  expect(
    pageStatusLabels.pageOf({ from: 1, to: 20, total: { kind: "exact", value: 4000 }, page: 2, pageCount: 1200 }, "en"),
  ).toBe("Page 2 of 1,200")
})

const row = z.object({ id: z.number(), subject: z.string() })

test("ResourceTable footer=page says the page in the data layer's language", async () => {
  const resource = defineResource("footer-tickets", {
    one: "Ticket",
    other: "Tickets",
    service: memoryService(row, {
      rows: Array.from({ length: 21 }, (_, index) => ({ id: index + 1, subject: `Ticket ${String(index + 1)}` })),
    }),
    title: (ticket) => ticket.subject,
    fields: {
      id: data(z.number()),
      subject: text({ label: "Asunto" }),
    },
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const Layer = ({ children }: { children: ReactNode }) => (
    <DataLayer client={client} router={memoryRouter("/")} locale={spanish}>
      {children}
    </DataLayer>
  )
  render(
    <Layer>
      <ResourceTable resource={resource} pageSize={20} footer={ServerDataTableFooter.page} />
    </Layer>,
  )
  expect(await screen.findByText("Página 1 de 2")).toBeTruthy()
})

test("a resource's list with no rows says its empty sentence once, and 0 results in the status", async () => {
  const empty = defineResource("tickets", {
    one: "Ticket",
    other: "Tickets",
    service: memoryService(row, { rows: [] }),
    title: (ticket) => ticket.subject,
    fields: {
      id: data(z.number()),
      subject: text({ label: "Asunto" }),
    },
  })
  render(
    <DataLayer client={createDataClient()} router={memoryRouter("/tickets")}>
      <ResourceTable resource={empty} />
    </DataLayer>,
  )
  await waitFor(() => expect(status()).toBe("0 results"))
  expect(screen.getAllByText("No tickets")).toHaveLength(1)
})
