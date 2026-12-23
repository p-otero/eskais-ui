import { type ColumnDef, defineAction, defineResource, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, text } from "@/components/ui/fields"
import { ActionForm } from "@/components/ui/resource-action-form"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"

afterEach(cleanup)

const agent = createAgent()

const product = z.object({ id: z.number(), name: z.string(), sku: z.string() })
type Product = z.infer<typeof product>

function shop(name = "Chair", replaces = false) {
  const memory = memoryService(product, { rows: [{ id: 1, name, sku: " S1 " }] })
  const service = { ...memory, capabilities: { ...memory.capabilities, ...(replaces ? { replaces: true } : {}) } }
  const create = vi.spyOn(service, "create")
  const update = vi.spyOn(service, "update")
  const products = defineResource("trimmed", {
    one: "Product",
    other: "Products",
    service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Name", required: true }),
      sku: text({ label: "Code" }),
    },
  })
  return { create, update, products }
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/")}>
      {children}
      <ToastStack labels={{ close: "Close" }} />
    </DataLayer>
  )
}

const box = async (name: string) => screen.findByRole<HTMLInputElement>("textbox", { name })
const type = async (name: string, value: string) => fireEvent.input(await box(name), { target: { value } })
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }))

test("a form keeps what's typed in the box and sends it trimmed; only spaces are nothing", async () => {
  const { create, products } = shop()
  render(
    <Layer>
      <ResourceForm resource={products} draft={false} />
    </Layer>,
  )
  await type("Name", "   ")
  press("Create product")
  await waitFor(async () => expect((await box("Name")).getAttribute("aria-invalid")).toBe("true"))
  expect(create).not.toHaveBeenCalled()
  await type("Name", "  Oak table ")
  expect((await box("Name")).value).toBe("  Oak table ")
  press("Create product")
  await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
  expect(create.mock.calls[0]?.[0]).toMatchObject({ name: "Oak table" })
})

test("an edit sends only what changed, never a text nobody touched or that only gained spaces", async () => {
  const { update, products } = shop()
  render(
    <Layer>
      <ResourceForm resource={products} id={1} draft={false} />
    </Layer>,
  )
  await type("Name", " Stool ")
  await type("Code", "  S1  ")
  press("Save changes")
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  expect(update.mock.calls[0]?.[1]).toEqual({ name: "Stool" })
})

test("a save of the whole record sends an untouched text as it came", async () => {
  const { update, products } = shop("Chair", true)
  render(
    <Layer>
      <ResourceForm resource={products} id={1} draft={false} />
    </Layer>,
  )
  await type("Name", " Stool ")
  press("Save changes")
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  expect(update.mock.calls[0]?.[1]).toMatchObject({ name: "Stool", sku: " S1 " })
})

const columns: ColumnDef<Product>[] = [{ key: "name", editable: true }, { key: "sku" }]

async function table() {
  const made = shop()
  render(
    <Layer>
      <ResourceTable resource={made.products} columns={columns} rowActions={false} />
    </Layer>,
  )
  const cell = await screen.findByRole("group", { name: "Name, Chair" })
  const display = within(cell)
    .getAllByRole("button")
    .find((button) => button.getAttribute("aria-describedby") !== null)!
  const edit = async (keys: string) => {
    const user = userEvent.setup()
    display.focus()
    await user.keyboard("{F2}")
    await user.clear(within(cell).getByRole("textbox"))
    await user.type(within(cell).getByRole("textbox"), `${keys}{Enter}`)
  }
  return { ...made, edit, cell }
}

test("a cell saves the text trimmed, refuses one of only spaces and saves nothing for spaces added", async () => {
  const { update, edit, cell } = await table()
  await edit("  Chair  ")
  await waitFor(() => expect(within(cell).queryByRole("textbox")).toBeNull())
  expect(update).not.toHaveBeenCalled()
  await edit("   ")
  expect(within(cell).getByRole("textbox")).toBeTruthy()
  expect(update).not.toHaveBeenCalled()
  await userEvent.setup().type(within(cell).getByRole("textbox"), "Stool {Enter}")
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
  expect(update.mock.calls[0]?.[1]).toEqual({ name: "Stool" })
})

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

const act = (action: string, args: unknown[]) => agent.act({ steps: [{ ref: refOf("resource"), action, args }] })

test("an agent's values are trimmed, and one of only spaces fails its step", async () => {
  const { create, update } = await table()
  const blank = await act("create", [{ values: { name: "   ", sku: "" } }])
  expect(blank.ok).toBe(false)
  expect(blank.error?.message).toContain("name")
  expect(create).not.toHaveBeenCalled()
  expect((await act("create", [{ values: { name: " Desk ", sku: "" } }])).ok).toBe(true)
  expect(create.mock.calls[0]?.[0]).toMatchObject({ name: "Desk" })
  expect((await act("update", [{ id: 1, values: { name: " Bench " } }])).ok).toBe(true)
  expect(update.mock.calls[0]?.[1]).toMatchObject({ name: "Bench", sku: " S1 " })
})

test("an action's form runs with the text trimmed", async () => {
  const run = vi.fn((_input: { reason: string }) => Promise.resolve())
  const close = defineAction({
    id: "shop.close",
    label: "Close shop",
    input: { reason: text({ label: "Reason", required: true }) },
    run,
  })
  render(
    <Layer>
      <ActionForm action={close} />
    </Layer>,
  )
  await type("Reason", "   ")
  press("Close shop")
  await waitFor(async () => expect((await box("Reason")).getAttribute("aria-invalid")).toBe("true"))
  expect(run).not.toHaveBeenCalled()
  await type("Reason", " Holidays ")
  press("Close shop")
  await waitFor(() => expect(run).toHaveBeenCalledTimes(1))
  expect(run.mock.calls[0]?.[0]).toEqual({ reason: "Holidays" })
})
