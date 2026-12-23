import { defineResource, memoryRouter, memoryService } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { resourceDetailKey } from "@eskais/app-sdk/blocks/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import { useState, type ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { data, text, number } from "@/components/ui/fields"
import { ResourceForm } from "@/components/ui/resource-form"
import { ToastStack } from "@/components/ui/toast"
import { parseActionRefusal } from "@/lib/action-refusal"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

const product = z.object({
  id: z.number(),
  name: z.string().min(1),
  price: z.number().min(0),
})
function shop() {
  const service = memoryService(product, {
    rows: [{ id: 1, name: "Silla", price: 89 }],
    versioned: true,
  })
  const products = defineResource("products", {
    one: "Producto",
    other: "Productos",
    service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre", required: true }),
      price: number({ label: "Precio", required: true, min: 0 }),
    },
  })
  return { service, products }
}

function Layer({ children, client: given }: { children: ReactNode; client?: QueryClient }) {
  const client = given ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/products/1/edit")} locale={spanish}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const signal = () => new AbortController().signal

async function editAfterSomeoneElse(service: ReturnType<typeof shop>["service"]) {
  const name = await screen.findByRole("textbox", { name: "Nombre" })
  await service.update(1, { price: 120 }, { signal: signal() })
  fireEvent.input(name, { target: { value: "Silla nórdica" } })
  fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
  return screen.findByRole("dialog", { name: "Silla ha cambiado mientras editabas" })
}

const checked = (group: HTMLElement) =>
  within(group)
    .getAllByRole("radio")
    .map((radio) => radio.getAttribute("aria-checked"))

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("ResourceConflictDialog", () => {
  test("a save over a newer version shows yours, theirs and the original, and merges field by field", async () => {
    const { service, products } = shop()
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    const dialog = await editAfterSomeoneElse(service)
    const nameChoice = within(dialog).getByRole("radiogroup", { name: "Conservar en Nombre" })
    expect(within(dialog).queryByRole("radiogroup", { name: "Conservar en Precio" })).toBeNull()
    expect(within(nameChoice).getByText("Silla nórdica")).toBeTruthy()
    expect(checked(nameChoice)).toEqual(["true", "false"])
    expect(within(dialog).getByText(/Original: Silla/u)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar combinado" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(service.rows()[0]).toMatchObject({ name: "Silla nórdica", price: 120 })
  })

  test("keep mine saves your changes over the newer version and leaves the fields you didn't touch", async () => {
    const { service, products } = shop()
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    const dialog = await editAfterSomeoneElse(service)
    fireEvent.click(within(dialog).getByRole("button", { name: "Mantener lo mío" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(service.rows()[0]).toMatchObject({ name: "Silla nórdica", price: 120 })
  })

  test("take theirs drops the edit and shows the server's record in the form", async () => {
    const { service, products } = shop()
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    const dialog = await editAfterSomeoneElse(service)
    fireEvent.click(within(dialog).getByRole("button", { name: "Usar lo suyo" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(service.rows()[0]).toMatchObject({ name: "Silla", price: 120 })
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Nombre" }).value).toBe("Silla"))
  })

  test("agents choose a side per field, are told why a field can't be chosen, and merge", async () => {
    const { service, products } = shop()
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    await editAfterSomeoneElse(service)
    const conflict = refOf("resource-conflict")
    const unknown = await agent.act({ steps: [{ ref: conflict, action: "choose", args: ["color", "mine"] }] })
    expect(unknown.ok).toBe(false)
    expect(parseActionRefusal(unknown.error)).toMatchObject({ action: "choose", kind: "unavailable" })
    expect(unknown.error?.message).toContain('Ningún campo llamado "color" difiere')
    const side = await agent.act({ steps: [{ ref: conflict, action: "choose", args: ["name", "ours"] }] })
    expect(side.error?.message).toContain('El lado es "mine" o "theirs", no "ours"')
    const chosen = await agent.act({ steps: [{ ref: conflict, action: "choose", args: ["name", "mine"] }] })
    expect(chosen.ok).toBe(true)
    const merged = await agent.act({ steps: [{ ref: conflict, action: "merge" }] })
    expect(merged.ok).toBe(true)
    await waitFor(() => expect(service.rows()[0]).toMatchObject({ name: "Silla nórdica", price: 120 }))
    const gone = await agent.act({ steps: [{ ref: conflict, action: "keepMine" }] })
    expect(gone.ok).toBe(false)
  })

  test("the form sends the version it read, through a render or a reload after someone else's save", async () => {
    const { service, products } = shop()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    function EditPage() {
      const [colleagueSaved, setColleagueSaved] = useState(false)
      const colleagueSaves = async () => {
        await service.update(1, { price: 120 }, { signal: signal() })
        await client.invalidateQueries({ queryKey: products.queryKey })
        setColleagueSaved(true)
      }
      return (
        <>
          <button type="button" onClick={() => void colleagueSaves()}>
            {colleagueSaved ? "Guardado por otro" : "Otro guarda"}
          </button>
          <ResourceForm resource={products} id={1} draft={false} />
        </>
      )
    }
    render(
      <Layer client={client}>
        <EditPage />
      </Layer>,
    )
    const name = await screen.findByRole("textbox", { name: "Nombre" })
    fireEvent.click(screen.getByRole("button", { name: "Otro guarda" }))
    await screen.findByRole("button", { name: "Guardado por otro" })
    await waitFor(() => expect(client.getQueryData(resourceDetailKey(products, "1"))).toMatchObject({ price: 120 }))
    fireEvent.input(name, { target: { value: "Silla nórdica" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
    expect(await screen.findByRole("dialog", { name: "Silla ha cambiado mientras editabas" })).toBeTruthy()
    expect(service.rows()[0]).toMatchObject({ name: "Silla", price: 120 })
  })
})
