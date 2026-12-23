import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import { defineLocale, defineResource, defineValues, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { ResourceTable } from "@/components/ui/resource-table"
import { data, text, choice } from "@/components/ui/fields"

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(Date.parse("2026-12-10T12:00:00Z"))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const InvoiceState = { draft: "draft", paid: "paid" } as const
const invoice = z.object({
  id: z.number(),
  number: z.string(),
  state: z.enum(InvoiceState),
  stateChangedAt: z.string(),
})
const catalogs = { en, es }

function show(code: keyof typeof catalogs) {
  const invoices = defineResource("state-invoices", {
    one: "Invoice",
    other: "Invoices",
    service: memoryService(invoice, {
      rows: [
        { id: 1, number: "F-1", state: InvoiceState.paid, stateChangedAt: "2026-12-07T09:00:00Z" },
        { id: 2, number: "F-2", state: InvoiceState.draft, stateChangedAt: "2026-12-10T10:30:00Z" },
      ],
    }),
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text(),
      state: choice(
        defineValues({ draft: { label: "Draft", tone: "neutral" }, paid: { label: "Paid", tone: "success" } }),
        { required: true },
      ),
      stateChangedAt: text({ column: false }),
    },
    states: { field: "state", since: "stateChangedAt" },
  })
  render(
    <DataLayer
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={memoryRouter("/invoices")}
      locale={defineLocale(code, { base: catalogs[code] })}
    >
      <ResourceTable resource={invoices} rowActions={false} />
    </DataLayer>,
  )
}

describe("a state column with the time in it", () => {
  test("reads the state with how long the record has been in it, in the layer's language", async () => {
    show("en")
    expect(await screen.findByText("Paid for 3 days")).toBeTruthy()
    expect(screen.getByText("Draft for 1 hour")).toBeTruthy()
  })

  test("words it in Spanish", async () => {
    show("es")
    expect(await screen.findByText("Paid desde hace 3 días")).toBeTruthy()
  })
})
