import { type RouterAdapter, type Session } from "@eskais/app-sdk"
import { DataLayer, useResourceMutations } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { Button } from "@/components/ui/button"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

import { shop } from "./fixtures/shop"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

function Layer({ children, router, session }: { children: ReactNode; router: RouterAdapter; session?: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} user={session?.user} locale={spanish}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
      <NavDialogs />
    </DataLayer>
  )
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("relations in the blocks", () => {
  test("a page reads each relation once, nested ones too, and shows titles, links and badges: no N+1", async () => {
    const store = shop()
    render(
      <Layer router={store.router} session={store.session}>
        <ResourceTable
          resource={store.orders}
          columns={["number", "customerId", { key: "customer.country.name", label: "País" }, "tagIds"]}
          pageSize={10}
        />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Pedidos" })
    const customer = store.customerService.rows().find((row) => row.id === 1)!
    const [link] = await within(table).findAllByRole("link", { name: customer.name })
    if (!link) throw new Error("No link.")
    expect(link.getAttribute("href")).toBe("/customers/1")
    expect(within(table).getAllByText("Urgente").length).toBeGreaterThan(0)
    expect(within(table).getAllByText(/España|Francia/u).length).toBeGreaterThan(0)
    expect(store.counts).toEqual({
      "orders.list": 1,
      "customers.getMany": 1,
      "countries.getMany": 1,
      "tags.getMany": 1,
    })
    await userEvent.setup({ delay: null }).click(link)
    expect(store.router.location().pathname).toBe("/customers/1")
  })

  test("a customer's orders are a tab on a real path, and New starts with the customer", async () => {
    const user = userEvent.setup({ delay: null })
    const store = shop({ path: "/customers/2" })
    render(
      <Layer router={store.router} session={store.session}>
        <ResourceDetail
          resource={store.customers}
          id={2}
          tabs={[{ id: "notes", label: "Notas", content: () => "Sin notas" }]}
        />
      </Layer>,
    )
    const tab = await screen.findByRole("tab", { name: "Pedidos" })
    expect(tab.getAttribute("aria-selected")).toBe("false")
    await user.click(tab)
    expect(store.router.location().pathname).toBe("/customers/2/orders")
    expect(tab.getAttribute("aria-selected")).toBe("true")
    const table = await screen.findByRole("table", { name: "Pedidos" })
    await waitFor(() => expect(within(table).getAllByRole("row").length).toBeGreaterThan(1))
    const numbers = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((row) => row.textContent ?? "")
    expect(numbers.every((text) => /PO-1(01|09|17)/u.test(text))).toBe(true)
    await user.click(screen.getByRole("button", { name: "Nuevo pedido" }))
    const dialog = await screen.findByRole("dialog", { name: "Nuevo pedido" })
    await user.type(within(dialog).getByRole("textbox", { name: /Número/u }), "PO-900")
    await user.click(within(dialog).getByRole("button", { name: "Crear pedido" }))
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Nuevo pedido" })).toBeNull(), {
      onTimeout: (error) => new Error(`${error.message}\n${dialog.textContent ?? ""}`),
    })
    expect(store.orderService.rows().find((row) => row.number === "PO-900")?.customerId).toBe(2)
  })

  test("an order's form edits its lines inline and its address, and saves them with it", async () => {
    const user = userEvent.setup({ delay: null })
    const store = shop({ path: "/orders/1/edit" })
    render(
      <Layer router={store.router} session={store.session}>
        <ResourceForm resource={store.orders} id={1} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Editar PO-100" })
    const lines = await within(form).findByRole("group", { name: "Líneas" })
    expect((within(lines).getByRole("textbox", { name: "Producto 1" }) as HTMLInputElement).value).toBe("Silla")
    expect((within(form).getByRole("textbox", { name: /Calle/u }) as HTMLInputElement).value).toBe("Gran Vía 1")
    await user.click(within(form).getByRole("button", { name: "Quitar la línea 2" }))
    await user.click(within(form).getByRole("button", { name: "Añadir línea" }))
    await user.type(within(lines).getByRole("textbox", { name: "Producto 2" }), "Lámpara")
    await user.type(within(lines).getByRole("textbox", { name: "Cantidad 2" }), "3")
    await user.click(within(form).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() =>
      expect(
        store.lineService
          .rows()
          .filter((row) => row.orderId === 1)
          .map((row) => [row.product, row.quantity]),
      ).toEqual([
        ["Silla", 2],
        ["Lámpara", 3],
      ]),
    )
  })

  test("a line that doesn't pass its schema stops the save with the error on its cell", async () => {
    const user = userEvent.setup({ delay: null })
    const store = shop({ path: "/orders/1/edit" })
    render(
      <Layer router={store.router} session={store.session}>
        <ResourceForm resource={store.orders} id={1} />
      </Layer>,
    )
    const form = await screen.findByRole("form", { name: "Editar PO-100" })
    await within(form).findByRole("group", { name: "Líneas" })
    await user.click(within(form).getByRole("button", { name: "Añadir línea" }))
    await user.click(within(form).getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() => expect(within(form).getAllByRole("alert").length).toBeGreaterThan(0))
    expect(store.lineService.rows().filter((row) => row.orderId === 1)).toHaveLength(2)
  })

  test("without access to customers the column shows the id and the combobox is off", async () => {
    const store = shop({ hideCustomers: true })
    const { unmount } = render(
      <Layer router={store.router} session={store.session}>
        <ResourceTable resource={store.orders} pageSize={5} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Pedidos" })
    await waitFor(() => expect(within(table).getAllByRole("row").length).toBeGreaterThan(1))
    expect(within(table).queryByRole("link", { name: /^Cliente:/u })).toBeNull()
    expect(store.counts["customers.getMany"]).toBeUndefined()
    unmount()
    render(
      <Layer router={store.router} session={store.session}>
        <ResourceForm resource={store.orders} />
      </Layer>,
    )
    const combobox = await screen.findByRole("combobox", { name: /Cliente/u })
    expect(combobox.hasAttribute("disabled") || combobox.getAttribute("aria-disabled") === "true").toBe(true)
  })

  test("agents read the related titles and open a related record", async () => {
    const store = shop()
    render(
      <Layer router={store.router} session={store.session}>
        <ResourceTable resource={store.orders} pageSize={5} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Pedidos" })
    const records = refOf("resource")
    const customer = store.customerService.rows().find((row) => row.id === 2)!
    await waitFor(() => expect(agent.snapshot().some((item) => item.label === customer.name)).toBe(true))
    expect((await agent.act({ steps: [{ ref: records, action: "get", args: [{ id: 2 }] }] })).ok).toBe(true)
    const opened = await agent.act({
      steps: [{ ref: records, action: "openRelated", args: [{ id: 2, relation: "customer" }] }],
    })
    expect(opened.ok).toBe(true)
    expect(store.router.location().pathname).toBe("/customers/2")
    const unknown = await agent.act({
      steps: [{ ref: records, action: "openRelated", args: [{ id: 2, relation: "nope" }] }],
    })
    expect(unknown.error?.message).toContain("no hay ninguna relación «nope»")
  })

  test("changing a customer updates the orders that show it", async () => {
    const user = userEvent.setup({ delay: null })
    const store = shop()
    function Rename() {
      const mutations = useResourceMutations(store.customers)
      return <Button onClick={() => void mutations.update(1, { name: "Renombrado S.A." })}>Renombrar</Button>
    }
    render(
      <Layer router={store.router} session={store.session}>
        <ResourceTable resource={store.orders} pageSize={5} />
        <Rename />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Pedidos" })
    const { name } = store.customerService.rows().find((row) => row.id === 1)!
    await within(table).findAllByRole("link", { name })
    await act(() => user.click(screen.getByRole("button", { name: "Renombrar" })))
    expect(await within(table).findByRole("link", { name: "Renombrado S.A." })).toBeTruthy()
  })
})
