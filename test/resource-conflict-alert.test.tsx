import esCatalog from "@eskais/app-sdk/locales/es.json"
import {
  ConflictMode,
  createSession,
  defineSettings,
  restErrors,
  ServiceFailure,
  type PreferencesStore,
  defineLocale,
  defineResource,
  memoryRouter,
  memoryService,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer, useEditConflict } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import { NavSettings } from "@/components/ui/nav-settings"
import { ResourceConflictAlert } from "@/components/ui/resource-conflict-alert"
import { RefusedEdit, ResourceForm } from "@/components/ui/resource-form"
import { ToastStack } from "@/components/ui/toast"

import { axeViolations } from "./axe"

afterEach(cleanup)

const product = z.object({
  id: z.number(),
  name: z.string().min(1).meta({ title: "Nombre" }),
  price: z.number().min(0).meta({ title: "Precio" }),
  active: z.boolean().meta({ title: "Activo" }),
})
type Product = z.infer<typeof product>

const es = defineLocale("es", {
  base: esCatalog,
  messages: {
    resources: {
      products: {
        one: "producto",
        other: "productos",
        submit: { create: "Crear producto", edit: "Guardar producto" },
        success: { edit: "Producto {title} guardado a {price} €" },
      },
    },
  },
})

function shop(mode?: ConflictMode) {
  const service = memoryService(product, {
    rows: [{ id: 1, name: "Silla", price: 89, active: true }],
    versioned: true,
  })
  const products = defineResource<Product>()({
    key: "products",
    schema: product,
    service,
    title: (row) => row.name,
    fields: [{ key: "name" }, { key: "price" }],
    columns: [{ key: "name" }, { key: "price" }],
    concurrency: { version: (row) => service.versionOf?.(row), ...(mode ? { mode, saveAnyway: true } : {}) },
  })
  return { service, products }
}

function Layer({ children, session }: { children: ReactNode; session?: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/products/1/edit")} locale={es} {...(session ? { session } : {})}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

const signal = () => new AbortController().signal

async function findConflictAlert() {
  const title = await screen.findByText("Otra persona ha cambiado este producto.")
  const alert = title.closest<HTMLElement>('[role="alert"]')
  if (!alert) throw new Error("The conflict isn't an alert.")
  return alert
}

const openingField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Apertura" })

const conflictAlertShown = () => screen.queryByText("Otra persona ha cambiado este producto.") !== null

async function saveAfterSomeoneElse(service: ReturnType<typeof shop>["service"]) {
  const name = await screen.findByRole("textbox", { name: "Nombre" })
  await service.update(1, { price: 120 }, { signal: signal() })
  fireEvent.input(name, { target: { value: "Silla nórdica" } })
  fireEvent.click(screen.getByRole("button", { name: "Guardar producto" }))
  return findConflictAlert()
}

describe("ResourceForm with ConflictMode.alert", () => {
  test("a stale save shows one alert; Reload drops the edit and shows the server's record", async () => {
    const { service, products } = shop(ConflictMode.alert)
    const { container } = render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    const alert = await saveAfterSomeoneElse(service)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(container.querySelector('[data-slot="form-root-error"]')).toBeNull()
    expect(await axeViolations(container)).toEqual([])
    fireEvent.click(within(alert).getByRole("button", { name: "Recargar" }))
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Nombre" }).value).toBe("Silla"))
    expect(conflictAlertShown()).toBe(false)
    expect(service.rows()[0]).toMatchObject({ name: "Silla", price: 120 })
  })

  test("Save anyway sends the changed fields over the newer version, keeping the other person's change", async () => {
    const { service, products } = shop(ConflictMode.alert)
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    const alert = await saveAfterSomeoneElse(service)
    const overwrite = within(alert).getByRole("button", { name: "Guardar igualmente" })
    expect(overwrite.getAttribute("data-agent-confirm")).toBe("Guardar igualmente")
    fireEvent.click(overwrite)
    expect(await screen.findByText("Producto Silla nórdica guardado a 120 €")).toBeTruthy()
    expect(service.rows()[0]).toMatchObject({ name: "Silla nórdica", price: 120 })
  })

  test("the conflict prop picks the alert over the resource's dialog, without Save anyway unless asked", async () => {
    const { service, products } = shop()
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} conflict={ConflictMode.alert} />
      </Layer>,
    )
    const alert = await saveAfterSomeoneElse(service)
    expect(within(alert).queryByRole("button", { name: "Guardar igualmente" })).toBeNull()
  })
})

function ActiveToggle({ products }: { products: ReturnType<typeof shop>["products"] }) {
  const conflict = useEditConflict(products, 1)
  return (
    <>
      <Button onClick={() => void conflict.save({ active: false })}>Desactivar</Button>
      <ResourceConflictAlert resource={products} conflict={conflict} saveAnyway />
    </>
  )
}

describe("useEditConflict with ResourceConflictAlert", () => {
  test("a single-field write over a newer version shows the alert, and Save anyway writes it", async () => {
    const { service, products } = shop()
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
        <ActiveToggle products={products} />
      </Layer>,
    )
    await screen.findByRole("textbox", { name: "Nombre" })
    await service.update(1, { price: 99 }, { signal: signal() })
    fireEvent.click(screen.getByRole("button", { name: "Desactivar" }))
    const alert = await findConflictAlert()
    fireEvent.click(within(alert).getByRole("button", { name: "Guardar igualmente" }))
    await waitFor(() => expect(service.rows()[0]).toMatchObject({ price: 99, active: false }))
    await waitFor(() => expect(conflictAlertShown()).toBe(false))
  })
})

describe("ResourceForm's words and read-only view", () => {
  test("the submit button comes from the catalog by stage", async () => {
    const { products } = shop()
    render(
      <Layer>
        <ResourceForm resource={products} draft={false} />
      </Layer>,
    )
    expect(await screen.findByRole("button", { name: "Crear producto" })).toBeTruthy()
  })

  test("a session that can't edit sees the record's values, formatted, without a form", async () => {
    const { products } = shop()
    const viewer = createSession({
      user: { id: "eva" },
      can: (action) => (action === "update" ? { allowed: false, reason: "Solo lectura." } : true),
    })
    const { container } = render(
      <Layer session={viewer}>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    expect(await screen.findByText("Solo lectura.")).toBeTruthy()
    expect(screen.getByText("Silla")).toBeTruthy()
    expect(screen.getByText("Precio")).toBeTruthy()
    expect(container.querySelector("form")).toBeNull()
    expect(screen.queryByRole("button", { name: "Guardar producto" })).toBeNull()
    expect(await axeViolations(container)).toEqual([])
    cleanup()
    render(
      <Layer session={viewer}>
        <ResourceForm resource={products} id={1} draft={false} refused={RefusedEdit.form} />
      </Layer>,
    )
    const name = await screen.findByRole("textbox", { name: "Nombre" })
    expect(name.hasAttribute("disabled") || name.hasAttribute("readonly")).toBe(true)
  })
})

describe("NavSettings with versioned settings", () => {
  test("a save over newer settings shows the alert; Save anyway sends them over the new version", async () => {
    const hours = z.object({ opening: z.string().meta({ title: "Apertura" }) })
    let record = { opening: "09:00", version: 1 }
    const sent: unknown[] = []
    const storage: PreferencesStore = {
      get: () => Promise.resolve(record),
      set(_key, value) {
        sent.push(value)
        const body = hours.extend({ version: z.number() }).parse(value)
        if (body.version !== record.version)
          return Promise.reject(
            new ServiceFailure(restErrors({ status: 409, body: { code: "version_conflict", current: record } })),
          )
        record = { ...body, version: record.version + 1 }
        return Promise.resolve(record)
      },
    }
    const settings = defineSettings({
      id: "hours",
      schema: hours,
      defaults: { opening: "08:00" },
      storage,
      version: "version",
      crossTab: false,
    })
    render(
      <Layer>
        <NavSettings settings={settings} />
      </Layer>,
    )
    await waitFor(() => expect(openingField().value).toBe("09:00"))
    const opening = openingField()
    record = { opening: "10:00", version: 2 }
    fireEvent.input(opening, { target: { value: "07:00" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }))
    const title = await screen.findByText("Otra persona ha cambiado estos ajustes.")
    const alert = title.closest<HTMLElement>('[role="alert"]')!
    fireEvent.click(within(alert).getByRole("button", { name: "Guardar igualmente" }))
    await waitFor(() => expect(record).toEqual({ opening: "07:00", version: 3 }))
    expect(sent.at(-1)).toEqual({ opening: "07:00", version: 2 })
    await waitFor(() => expect(screen.queryByText("Otra persona ha cambiado estos ajustes.")).toBeNull())
  })
})
