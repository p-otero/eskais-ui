import { defineBulkAction } from "@eskais/app-sdk"
import { SelectionMode } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceTable, SelectionBarVisibility } from "@/components/ui/resource-table"

import { backoffice } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

function setup(selectionBar?: SelectionBarVisibility) {
  const office = backoffice()
  const ran: number[] = []
  const refund = defineBulkAction(office.customers, {
    id: "customers.refund",
    label: "Reembolsar",
    each: (row) => {
      ran.push(row.id)
      return Promise.resolve()
    },
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const layer = (children: ReactNode) => (
    <DataLayer client={client} router={office.router} locale={spanish}>
      {children}
      <NavDialogs />
    </DataLayer>
  )
  render(
    layer(
      <ResourceTable
        resource={office.customers}
        rowActions={[refund]}
        bulkActions={[refund]}
        selection={SelectionMode.multiple}
        {...(selectionBar === undefined ? {} : { selectionBar })}
      />,
    ),
  )
  return { ran }
}

function bar() {
  return document.querySelector<HTMLElement>("[data-slot=resource-selection-bar]")
}

describe("ResourceTable's selection bar", () => {
  test("shows only while rows are selected by default", async () => {
    setup()
    await screen.findByRole("table", { name: "Clientes" })
    expect(bar()).toBeNull()
    expect(screen.queryByRole("button", { name: "Reembolsar" })).toBeNull()
  })

  test("SelectionBarVisibility.always keeps it with no row selected: 0 selected, its actions off", async () => {
    const { ran } = setup(SelectionBarVisibility.always)
    const table = await screen.findByRole("table", { name: "Clientes" })
    const shown = bar()
    expect(shown?.textContent).toContain("0 seleccionados")
    const refund = within(shown!).getByRole<HTMLButtonElement>("button", { name: "Reembolsar" })
    expect(refund.disabled).toBe(true)
    expect(within(shown!).getByRole<HTMLButtonElement>("button", { name: "Quitar la selección" }).disabled).toBe(true)

    const refused = await agent.act({ steps: [{ ref: "Reembolsar", action: "press" }] })
    expect(refused.ok).toBe(false)
    expect(ran).toEqual([])

    await waitFor(() => expect(within(table).getAllByRole("checkbox").length).toBeGreaterThan(2))
    fireEvent.click(within(table).getAllByRole("checkbox")[1]!)
    await waitFor(() =>
      expect(within(bar()!).getByRole<HTMLButtonElement>("button", { name: "Reembolsar" }).disabled).toBe(false),
    )
    const result = await agent.act({ steps: [{ ref: "Reembolsar", action: "press" }] })
    expect(result.ok, result.error?.message).toBe(true)
    await waitFor(() => expect(ran).toHaveLength(1))
    await waitFor(() => expect(bar()?.textContent).toContain("0 seleccionados"))
  })
})
