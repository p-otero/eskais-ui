import { act, cleanup, render, screen } from "@testing-library/react"
import { defineResource, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { startRead } from "@/components/ui/server-data-queries"
import { afterEach, expect, test, vi } from "vitest"
import { z } from "zod"

import { relation, text, data } from "@/components/ui/fields"
import { loadLazyModules } from "@/components/ui/use-lazy-module"

afterEach(cleanup)

let open = () => {}
const gate = new Promise<void>((resolve) => {
  open = resolve
})

vi.mock("@/components/ui/resource-screen", async (importOriginal) => {
  await gate
  return importOriginal()
})

vi.mock("@/components/ui/server-data-queries", async (importOriginal) => {
  const queries = await importOriginal<typeof import("@/components/ui/server-data-queries")>()
  return { ...queries, startRead: vi.fn(queries.startRead) }
})

function shop() {
  const customerService = memoryService(z.object({ id: z.number(), name: z.string() }), {
    rows: [{ id: 4, name: "Ada" }],
  })
  const customers = defineResource("customers", {
    one: "Customer",
    other: "Customers",
    service: customerService,
    title: ({ name }) => name,
    fields: { id: data(z.number()), name: text({ label: "Name" }) },
  })
  const service = memoryService(z.object({ id: z.number(), code: z.string(), customerId: z.number() }), {
    rows: [{ id: 1, code: "PO-1", customerId: 4 }],
  })
  const get = vi.spyOn(service, "get")
  const list = vi.spyOn(service, "list")
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service,
    title: ({ code }) => code,
    fields: {
      id: data(z.number()),
      code: text({ label: "Code" }),
      customerId: relation(() => customers, { label: "Customer", show: "name", load: true }),
    },
  })
  return { orders, get, list }
}

async function openAt(path: string) {
  // Spec: imported after the setup loaded every lazy module, so the screen's module is still on its way.
  const { ResourcePage } = await import("@/components/ui/resource-page")
  const made = shop()
  const page = (
    <DataLayer router={memoryRouter(path)}>
      <ResourcePage resource={made.orders} />
    </DataLayer>
  )
  const shown = render(page)
  await act(() => Promise.resolve())
  return { ...made, page, ...shown }
}

// Spec: one test, in this order: the module comes once for the whole file.
test("a record's page asks for its record beside its module, once, a new record's page asks for none, and with its module here nothing is asked for ahead", async () => {
  const create = await openAt("/orders/new")
  expect(create.get).not.toHaveBeenCalled()
  create.unmount()

  const edit = await openAt("/orders/1/edit")
  expect(edit.get).toHaveBeenCalledTimes(1)
  edit.unmount()

  const detail = await openAt("/orders/1")
  expect(detail.get).toHaveBeenCalledTimes(1)
  expect(detail.get.mock.calls[0]?.[0]).toBe(1)
  expect(screen.queryByRole("heading", { name: "PO-1" })).toBeNull()

  open()
  await act(loadLazyModules)
  detail.rerender(detail.page)
  expect(await screen.findByRole("heading", { name: "PO-1" })).toBeTruthy()
  expect(await screen.findByText("Ada")).toBeTruthy()
  expect(detail.get).toHaveBeenCalledTimes(1)
  expect(detail.list).not.toHaveBeenCalled()
  detail.unmount()

  expect(startRead).toHaveBeenCalled()
  vi.mocked(startRead).mockClear()
  const here = await openAt("/orders/1")
  expect(await screen.findByRole("heading", { name: "PO-1" })).toBeTruthy()
  expect(here.get).toHaveBeenCalledTimes(1)
  expect(startRead).not.toHaveBeenCalled()
})
