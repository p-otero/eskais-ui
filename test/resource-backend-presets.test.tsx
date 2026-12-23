import es from "@eskais/app-sdk/locales/es.json"
import {
  bodyVersion,
  defineLocale,
  defineResource,
  ErrorFormat,
  HttpMethod,
  ifMatchVersion,
  memoryRouter,
  restService,
  type VersionTransport,
} from "@eskais/app-sdk"
import { springService } from "@eskais/app-sdk/spring"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { ResourceForm } from "@/components/ui/resource-form"
import { ToastStack } from "@/components/ui/toast"
import { data, text, number } from "@/components/ui/fields"

afterEach(cleanup)

const product = z.object({
  id: z.number(),
  name: z.string(),
  price: z.number().min(0),
  version: z.number(),
})
type Product = z.infer<typeof product>

const locale = defineLocale("es", {
  base: es,
  messages: {
    errors: {
      codes: {
        required: "{field} es obligatorio.",
        precondition_required: "Vuelve a abrir el registro antes de guardarlo.",
      },
    },
  },
})

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } })

const springStale = {
  timestamp: "2027-03-15T09:00:00.000Z",
  status: 412,
  error: "Precondition Failed",
  message: "This product was changed by someone else.",
  path: "/api/products/1",
}

function bodyOf(init: RequestInit | undefined): Record<string, unknown> {
  const parsed: unknown = typeof init?.body === "string" ? JSON.parse(init.body) : {}
  return typeof parsed === "object" && parsed !== null ? { ...parsed } : {}
}

const springMissingVersion = {
  timestamp: "2027-03-15T09:00:00.000Z",
  status: 428,
  error: "Precondition Required",
  message: "Send If-Match with the version you edited.",
  path: "/api/products/1",
}

function backend(style: ErrorFormat, { versioned = true }: { versioned?: boolean } = {}) {
  const server = { row: { id: 1, name: "Silla", price: 89, version: 1 } satisfies Product }
  const send: typeof fetch = (input, init) => {
    const method = init?.method ?? "GET"
    const headers = new Headers(init?.headers)
    const etag = { ETag: `"${String(server.row.version)}"` }
    if (method === HttpMethod.get) return Promise.resolve(json(server.row, 200, etag))
    const body = bodyOf(init)
    if (body.name === "")
      return Promise.resolve(
        json(
          {
            message: "Validation failed.",
            code: "validation_failed",
            errors: [{ field: "name", code: "required", message: "Name is required." }],
          },
          422,
        ),
      )
    if (style === ErrorFormat.spring && !headers.has("if-match"))
      return Promise.resolve(json(springMissingVersion, 428))
    const sent = style === ErrorFormat.rest ? body.version : Number(/\d+/u.exec(headers.get("if-match") ?? "")?.[0])
    if (sent !== server.row.version)
      return Promise.resolve(
        style === ErrorFormat.rest
          ? json(
              { message: "This task was changed by someone else.", code: "version_conflict", current: server.row },
              409,
            )
          : json(springStale, 412),
      )
    const { version: _sent, ...patch } = body
    server.row = { ...server.row, ...patch, version: server.row.version + 1 }
    return Promise.resolve(json(server.row, 200, etag))
  }
  const version: VersionTransport = style === ErrorFormat.rest ? bodyVersion() : ifMatchVersion()
  const service =
    style === ErrorFormat.rest
      ? restService<Product, number>("/api/products", { fetch: send, errorFormat: ErrorFormat.rest, version })
      : springService<Product, number>("/api/products", {
          fetch: send,
          errorFormat: ErrorFormat.spring,
          ...(versioned ? { version } : {}),
          updateMethod: HttpMethod.put,
        })
  const products = defineResource("products", {
    one: "Producto",
    other: "Productos",
    service,
    title: (row) => row.name,
    fields: {
      id: data(z.number()),
      name: text({ label: "Nombre" }),
      price: number({ label: "Precio", required: true, min: 0 }),
      version: number({ readOnly: true }),
    },
  })
  const colleagueSaves = () => {
    server.row = { ...server.row, price: 120, version: server.row.version + 1 }
  }
  return { server, products, colleagueSaves }
}

function Layer({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={memoryRouter("/products/1/edit")} locale={locale}>
      {children}
      <ToastStack labels={{ close: "Cerrar" }} />
    </DataLayer>
  )
}

describe("ResourceForm over real backend shapes", () => {
  for (const style of [ErrorFormat.rest, ErrorFormat.spring]) {
    test(`a stale save opens the conflict dialog (${style === ErrorFormat.rest ? "409 with the record" : "412, read again"})`, async () => {
      const { server, products, colleagueSaves } = backend(style)
      render(
        <Layer>
          <ResourceForm resource={products} id={1} draft={false} />
        </Layer>,
      )
      const name = await screen.findByRole("textbox", { name: "Nombre" })
      colleagueSaves()
      fireEvent.input(name, { target: { value: "Silla nórdica" } })
      fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
      const dialog = await screen.findByRole("dialog", { name: "Silla ha cambiado mientras editabas" })
      expect(within(dialog).getByRole("radiogroup", { name: "Conservar en Nombre" })).toBeTruthy()
      expect(within(dialog).queryAllByRole("radiogroup", { name: "Conservar en Precio" })).toHaveLength(
        style === ErrorFormat.rest ? 0 : 1,
      )
      fireEvent.click(within(dialog).getByRole("button", { name: "Guardar combinado" }))
      await waitFor(() => expect(server.row).toMatchObject({ name: "Silla nórdica", price: 120, version: 3 }))
    })
  }

  test("a backend code gets the catalog's message on its field, with the field's label", async () => {
    const { products } = backend(ErrorFormat.rest)
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    const name = await screen.findByRole("textbox", { name: "Nombre" })
    fireEvent.input(name, { target: { value: "" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
    expect(await screen.findByText("Nombre es obligatorio.")).toBeTruthy()
    expect(screen.queryByText("Name is required.")).toBeNull()
  })

  test("a 428 says what the catalog words for precondition_required, not the generic failure", async () => {
    const { products } = backend(ErrorFormat.spring, { versioned: false })
    render(
      <Layer>
        <ResourceForm resource={products} id={1} draft={false} />
      </Layer>,
    )
    const name = await screen.findByRole("textbox", { name: "Nombre" })
    fireEvent.input(name, { target: { value: "Silla nórdica" } })
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }))
    expect(await screen.findByText("Vuelve a abrir el registro antes de guardarlo.")).toBeTruthy()
  })
})
