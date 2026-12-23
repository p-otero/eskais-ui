import es from "@eskais/app-sdk/locales/es.json"
import {
  defineLocale,
  defineNav,
  defineResource,
  defineValues,
  Gender,
  memoryRouter,
  memoryService,
  navItem,
  readOnlyService,
  type Locale,
  type ResourceRoutes,
  type RouterAdapter,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, within } from "@testing-library/react"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import { NavScreen } from "@/components/ui/nav-screen"
import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourcePage } from "@/components/ui/resource-page"
import { ResourceTable } from "@/components/ui/resource-table"
import { parseActionRefusal } from "@/lib/action-refusal"
import { data, text, choice } from "@/components/ui/fields"

afterEach(cleanup)

const agent = createAgent({ allow: () => true })

const LineStatus = { open: "open", shipped: "shipped" } as const
const line = z.object({ id: z.number(), sku: z.string(), status: z.enum(LineStatus) })
type Line = z.infer<typeof line>

const rows: Line[] = [
  { id: 1, sku: "A-1", status: LineStatus.open },
  { id: 2, sku: "B-2", status: LineStatus.shipped },
]

const locale = defineLocale("es", {
  base: es,
  messages: {
    resources: {
      lines: {
        one: "Línea",
        other: "Líneas",
        gender: Gender.feminine,
        fields: { sku: "Referencia", status: "Estado" },
        values: { status: { open: "Abierta", shipped: "Enviada" } },
        tabs: { tracking: "Seguimiento" },
      },
    },
  },
})

function Layer({ children, router }: { children: ReactNode; router: RouterAdapter }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} router={router} locale={locale satisfies Locale}>
      {children}
    </DataLayer>
  )
}

function lines(options: { readOnly?: boolean; routes?: ResourceRoutes<Line, number> } = {}) {
  const service = memoryService(line, { rows })
  return defineResource<Line>()("lines", {
    one: "Línea",
    other: "Líneas",
    schema: line,
    service: options.readOnly === true ? readOnlyService(service) : service,
    title: (row) => row.sku,
    fields: {
      id: data(z.number()),
      sku: text({ label: "Referencia" }),
      status: choice(
        defineValues({ open: { label: "Abierta", tone: "info" }, shipped: { label: "Enviada", tone: "success" } }),
        { label: "Estado", required: true },
      ),
    },
    detail: {
      tabs: [
        { id: "tracking", content: (row) => <p>Seguimiento de {row.sku}</p> },
        { id: "history", label: "Historial", content: (row) => <p>Historial de {row.sku}</p> },
      ],
      sections: [{ id: "notes", title: "Notas", content: (row) => <p>Sin notas para {row.sku}</p> }],
      aside: (row) => <p>Al lado de {row.sku}</p>,
    },
    ...(options.routes ? { routes: options.routes } : {}),
  })
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("blocks in a Locale", () => {
  test("word the resource by convention, with its gender, and nothing in its definition", async () => {
    render(
      <Layer router={memoryRouter("/lines")}>
        <ResourcePage resource={lines()} />
      </Layer>,
    )
    const table = await screen.findByRole("table", { name: "Líneas" })
    expect(within(table).getByRole("columnheader", { name: /Referencia/u })).toBeTruthy()
    expect(await within(table).findByText("Abierta")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Nueva línea" })).toBeTruthy()
  })

  test("a record's page adds the resource's sections, side column and tabs, each tab on its path", async () => {
    const router = memoryRouter("/lines/1")
    render(
      <Layer router={router}>
        <ResourceDetail resource={lines()} id={1} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "A-1" })).toBeTruthy()
    expect(screen.getByText("Sin notas para A-1")).toBeTruthy()
    expect(screen.getByText("Al lado de A-1")).toBeTruthy()
    expect(screen.getByRole("tab", { name: "Seguimiento", selected: true })).toBeTruthy()
    act(() => screen.getByRole("tab", { name: "Historial" }).click())
    expect(router.location().pathname).toBe("/lines/1/history")
    expect(await screen.findByText("Historial de A-1")).toBeTruthy()
    act(() => router.navigate("/lines/1/tracking"))
    expect(await screen.findByRole("tab", { name: "Seguimiento", selected: true })).toBeTruthy()
  })

  test("a read-only service hides New and refuses an agent's create with why", async () => {
    render(
      <Layer router={memoryRouter("/lines")}>
        <ResourceTable resource={lines({ readOnly: true })} />
      </Layer>,
    )
    await screen.findByRole("table", { name: "Líneas" })
    const result = await agent.act({
      steps: [{ ref: refOf("resource"), action: "create", args: [{ values: { sku: "C-3" } }] }],
    })
    expect(result.ok).toBe(false)
    expect(result.error?.message).toContain("este recurso es de solo lectura")
    expect(parseActionRefusal(result.error)).toMatchObject({ action: "create", kind: "unavailable" })
    expect(screen.queryByRole("button", { name: "Nueva línea" })).toBeNull()
  })

  test("NavScreen draws the screens the resource's routes replace", async () => {
    const own = lines({
      routes: {
        list: () => <h1>Mis líneas</h1>,
        create: { segment: "nueva", screen: () => <h1>Alta propia</h1> },
        edit: ({ id }) => <h1>Edición {String(id)}</h1>,
      },
    })
    const router = memoryRouter("/lines")
    render(
      <Layer router={router}>
        <NavScreen nav={defineNav({ items: [navItem(own)] })} />
      </Layer>,
    )
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Mis líneas")
    act(() => router.navigate("/lines/nueva"))
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Alta propia")
    act(() => router.navigate("/lines/2/edit"))
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Edición 2")
    act(() => router.navigate("/lines/2"))
    expect(await screen.findByRole("heading", { name: "B-2" })).toBeTruthy()
  })
})
