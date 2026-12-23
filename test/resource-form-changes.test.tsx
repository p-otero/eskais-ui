import { defineResource, memoryRouter, memoryService, type ResourceService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { data, text, number } from "@/components/ui/fields"
import { ResourceForm } from "@/components/ui/resource-form"
import { ToastStack } from "@/components/ui/toast"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

afterEach(cleanup)

const product = z.object({
  id: z.number(),
  name: z.string().min(1),
  price: z.number().min(0),
  stock: z.number().min(0),
})
type Product = z.infer<typeof product>

function shop({ replaces = false } = {}) {
  const memory = memoryService(product, {
    rows: [{ id: 1, name: "Silla", price: 89, stock: 4 }],
    versioned: true,
  })
  const service: ResourceService<Product, number> = {
    ...memory,
    capabilities: { ...memory.capabilities, ...(replaces ? { replaces: true } : {}) },
  }
  const update = vi.spyOn(service, "update")
  const products = defineResource("products", {
    one: "Producto",
    other: "Productos",
    service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre", required: true }),
      price: number({ label: "Precio", required: true, min: 0 }),
      stock: number({ label: "Existencias", required: true, min: 0 }),
    },
    concurrency: { version: (row) => memory.versionOf?.(row) },
  })
  return { memory, update, products }
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/products/1/edit")} locale={spanish}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const signal = () => new AbortController().signal

async function rename(to: string) {
  const name = await screen.findByRole("textbox", { name: "Nombre" })
  fireEvent.input(name, { target: { value: to } })
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
}

describe("ResourceForm edit", () => {
  test("sends only the fields changed from the record as it was read, with its version", async () => {
    const { memory, update, products } = shop()
    const read = memory.versionOf?.(memory.rows()[0]!)
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    await rename("Silla nórdica")
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update.mock.calls[0]?.[1]).toEqual({ name: "Silla nórdica" })
    expect(update.mock.calls[0]?.[2]).toMatchObject({ version: read })
  })

  test("a save doesn't overwrite a field someone else changed meanwhile when the server merges", async () => {
    const { memory, products } = shop()
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} conflict={undefined} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: "Nombre" })
    await memory.update(1, { stock: 9 }, { signal: signal() })
    await rename("Silla nórdica")
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy())
    expect(memory.rows()[0]).toMatchObject({ name: "Silla", stock: 9 })
  })

  test("Undo sends back only the fields the save changed, with the saved version", async () => {
    const { memory, update, products } = shop()
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    await rename("Silla de roble")
    const toast = (await screen.findByText(/Silla de roble/u)).closest<HTMLElement>('[data-slot="toast"]')
    if (!toast) throw new Error("No toast after the save.")
    const saved = memory.rows()[0]!
    await userEvent.setup({ delay: null }).click(within(toast).getByRole("button", { name: "Deshacer" }))
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2))
    expect(update.mock.calls[1]?.[1]).toEqual({ name: "Silla" })
    expect(update.mock.calls[1]?.[2]).toMatchObject({ version: memory.versionOf?.(saved) })
    await waitFor(() => expect(memory.rows()[0]).toMatchObject({ name: "Silla", price: 89, stock: 4 }))
  })

  test("a service whose update replaces the record gets every field the form shows", async () => {
    const { update, products } = shop({ replaces: true })
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    await rename("Silla nórdica")
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1))
    expect(update.mock.calls[0]?.[1]).toEqual({ name: "Silla nórdica", price: 89, stock: 4 })
  })
})
