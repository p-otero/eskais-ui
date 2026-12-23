import { defineResource, defineValues, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { z } from "zod"

import { choice, data, text } from "@/components/ui/fields"
import { loadLazyModules } from "@/components/ui/use-lazy-module"

afterEach(cleanup)

let open = () => {}
const gate = new Promise<void>((resolve) => {
  open = resolve
})

// The scopes' module arrives only when the test opens the gate, as a slow chunk would.
vi.mock("@/components/ui/resource-page-scopes", async (importOriginal) => {
  await gate
  return importOriginal()
})

const order = z.object({ id: z.number(), number: z.string(), status: z.enum(["pending", "paid"]) })

test("a page with scopes asks for its first page, in the active scope, before the scopes' module is here", async () => {
  // Imported here, after the setup loaded every lazy module, so the scopes' module is still on its way.
  const { ResourcePage } = await import("@/components/ui/resource-page")
  const service = memoryService(order, {
    rows: [
      { id: 1, number: "SO-1", status: "pending" },
      { id: 2, number: "SO-2", status: "paid" },
    ],
  })
  const filters: unknown[] = []
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: {
      ...service,
      list: (query, context) => {
        filters.push(query.filter)
        return service.list(query, context)
      },
    },
    title: (row) => row.number,
    fields: {
      id: data(z.number()),
      number: text({ label: "Number" }),
      status: choice(defineValues({ pending: "Pending", paid: "Paid" }), { label: "Status", filter: true }),
    },
  })
  const page = (
    <DataLayer client={new QueryClient({ defaultOptions: { queries: { retry: false } } })} router={memoryRouter("/")}>
      <ResourcePage
        resource={orders}
        scopes={[
          { id: "pending", label: "Pending", filter: { status: "pending" } },
          { id: "paid", label: "Paid", filter: { status: "paid" } },
        ]}
      />
    </DataLayer>
  )
  const { unmount } = render(page)
  await act(() => Promise.resolve())
  expect(filters).toEqual([expect.objectContaining({ status: "pending" })])
  expect(screen.queryByRole("tab", { name: "Pending" })).toBeNull()

  open()
  // Spec: inside `act`, React doesn't retry a render that waited for a module (see `useModuleNow`), so the test draws it again.
  await act(loadLazyModules)
  unmount()
  render(page)
  expect(await screen.findByRole("tab", { name: "Pending", selected: true })).toBeTruthy()
  expect(await screen.findByText("SO-1")).toBeTruthy()
  expect(screen.queryByText("SO-2")).toBeNull()
})
