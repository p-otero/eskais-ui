import es from "@eskais/app-sdk/locales/es.json"
import {
  createSession,
  defineLocale,
  defineResource,
  defineValues,
  FieldKind,
  isPagePosition,
  memoryRouter,
  memoryService,
  refuse,
  ResourceAction,
  RevisionKind,
  type HistoryQuery,
  type HistorySource,
  type Revision,
  type RouterAdapter,
  type Session,
} from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { ResourceDetail } from "@/components/ui/resource-detail"
import { ResourceHistory } from "@/components/ui/resource-history"
import { resourceHistory, type ResourceHistoryHandle } from "@/components/ui/resource-history-primitive"
import { ResourceTable } from "@/components/ui/resource-table"
import { parseActionRefusal } from "@/lib/action-refusal"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"

const agent = createAgent()

afterEach(cleanup)

const OrderStatus = { draft: "draft", paid: "paid" } as const
const status = defineValues(OrderStatus, { labels: { draft: "Borrador", paid: "Pagado" } })

const order = z.object({
  id: z.number(),
  number: z.string().meta({ title: "Número" }),
  status: z.enum(["draft", "paid"]).meta({ title: "Estado" }),
  secret: z.string().meta({ title: "Clave" }),
  version: z.number(),
})
type Order = z.infer<typeof order>

const current: Order = { id: 1, number: "P-1", status: "paid", secret: "c", version: 3 }

const revisions: Revision<Order>[] = [
  {
    id: "r3",
    at: Date.UTC(2026, 11, 3),
    actor: { id: "u1", name: "Ana Ruiz" },
    reason: "Cobrado",
    snapshot: current,
  },
  {
    id: "r2",
    at: Date.UTC(2026, 11, 2),
    actor: { id: "u2" },
    snapshot: { ...current, status: "draft", secret: "b", version: 2 },
  },
  {
    id: "r1",
    at: Date.UTC(2026, 11, 1),
    snapshot: { ...current, number: "P-0", status: "draft", secret: "b", version: 1 },
  },
  {
    id: "r0",
    at: Date.UTC(2026, 10, 30),
    kind: RevisionKind.created,
    snapshot: { ...current, number: "P-0", status: "draft", secret: "a", version: 0 },
  },
]

function historySource(): HistorySource<Order, number> & { list: ReturnType<typeof vi.fn> } {
  return {
    list: vi.fn((_id: number, query: HistoryQuery) => {
      const page = isPagePosition(query.position) ? query.position.page : 1
      const start = (page - 1) * query.size
      return Promise.resolve({ items: revisions.slice(start, start + query.size), total: revisions.length })
    }),
  }
}

function ordersWith(history: HistorySource<Order, number> | undefined) {
  return defineResource<Order>()({
    key: "historyOrders",
    label: { one: "Pedido", other: "Pedidos" },
    schema: order,
    service: memoryService(order, { rows: [current] }),
    title: (row) => row.number,
    columns: [{ key: "number" }, { key: "status", values: status }],
    fields: [{ key: "number" }, { key: "status", values: status }, { key: "secret", as: FieldKind.password }],
    audit: history ? { history } : {},
  })
}

function Layer({
  children,
  session,
  path = "/historyOrders",
  router = memoryRouter(path),
  client,
}: {
  children: ReactNode
  session?: Session
  path?: string
  router?: RouterAdapter
  client?: QueryClient
}) {
  return (
    <DataLayer
      client={client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      router={router}
      session={session}
      locale={spanish}
    >
      {children}
    </DataLayer>
  )
}

const refOf = (component: string, label?: string) => {
  const entry = agent
    .snapshot()
    .find((item) => item.component === component && !item.offPage && (label === undefined || item.label === label))
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("ResourceHistory", () => {
  test("lists revisions newest first, opens one to its changes, and loads older ones", async () => {
    const source = historySource()
    const orders = ordersWith(source)
    render(
      <Layer>
        <ResourceHistory resource={orders} id={1} row={current} size={2} />
      </Layer>,
    )
    const timeline = await screen.findByRole("group", { name: "Historial de P-1" })
    const first = await within(timeline).findByRole("button", { name: /^Ana Ruiz cambió Estado y Clave/u })
    expect(within(timeline).queryByText(/u2/u)).toBeNull()
    expect(within(timeline).getByText("Motivo: Cobrado")).toBeTruthy()
    fireEvent.click(first)
    const changes = await within(timeline).findByRole("table")
    expect(within(changes).getByRole("row", { name: "Estado Borrador Pagado" })).toBeTruthy()
    expect(within(changes).getByRole("row", { name: "Clave Oculto Oculto" })).toBeTruthy()
    expect(within(changes).queryByText("c")).toBeNull()
    fireEvent.click(within(timeline).getByRole("button", { name: "Cargar más" }))
    expect(await within(timeline).findByRole("button", { name: /^u2 cambió Número/u })).toBeTruthy()
    expect(within(timeline).getByRole("button", { name: /^Alguien cambió Clave/u })).toBeTruthy()
    expect(within(timeline).getByRole("button", { name: /^Alguien creó el registro/u })).toBeTruthy()
    expect(within(timeline).queryByRole("button", { name: "Cargar más" })).toBeNull()
    expect(source.list).toHaveBeenCalledTimes(2)
  })

  test("a refused session sees why and reads nothing; an empty history says so", async () => {
    const source = historySource()
    const session = createSession({
      user: null,
      can: (use) => (use === ResourceAction.history ? refuse("solo auditoría") : true),
    })
    render(
      <Layer session={session}>
        <ResourceHistory resource={ordersWith(source)} id={1} />
      </Layer>,
    )
    expect(await screen.findByText("solo auditoría")).toBeTruthy()
    expect(source.list).not.toHaveBeenCalled()
    cleanup()
    render(
      <Layer>
        <ResourceHistory resource={ordersWith({ list: async () => ({ items: [] }) })} id={1} />
      </Layer>,
    )
    expect(await screen.findByText("Aún no hay cambios registrados.")).toBeTruthy()
  })

  const reviewed: Revision<Order>[] = [
    { id: "a4", at: Date.UTC(2026, 11, 5), actor: { id: "u1", name: "Ana Ruiz" }, action: "approved", step: "finance" },
    {
      id: "a3",
      at: Date.UTC(2026, 11, 4),
      actor: { id: "u2", name: "Leo Gil" },
      action: "rejected",
      step: "manager",
      reason: "Falta el recibo",
      changes: [
        { path: "status", before: "paid", after: "draft" },
        { path: "secret", before: "x", after: "y" },
      ],
    },
    ...revisions,
  ]
  const reviewWords = defineLocale("es", {
    base: es,
    messages: {
      resources: {
        historyOrders: {
          did: { approved: "lo aprobó", rejected: "lo rechazó" },
          steps: { manager: "Responsable", finance: "Finanzas" },
        },
      },
    },
  })

  const list = () => Promise.resolve({ items: reviewed, total: reviewed.length })

  function renderReviewed() {
    render(
      <DataLayer client={new QueryClient()} locale={reviewWords}>
        <ResourceHistory resource={ordersWith({ list })} id={1} row={current} />
      </DataLayer>,
    )
    return screen.findByRole("group", { name: "Historial de P-1" })
  }

  test("actions read in the same timeline as changes, with their step and comment in sight", async () => {
    const timeline = await renderReviewed()
    await within(timeline).findByText("Ana Ruiz lo aprobó")
    const [approved, rejected, changed] = within(timeline).getAllByRole("listitem")
    expect(within(approved!).getByText("Finanzas")).toBeTruthy()
    expect(within(approved!).queryByRole("button")).toBeNull()
    expect(within(rejected!).getByText("Leo Gil lo rechazó")).toBeTruthy()
    expect(within(rejected!).getByText("Falta el recibo")).toBeTruthy()
    expect(within(changed!).getByText("Ana Ruiz cambió Estado y Clave")).toBeTruthy()
    expect(within(changed!).getByText("Motivo: Cobrado")).toBeTruthy()
    fireEvent.click(within(rejected!).getByRole("button"))
    const changes = await within(rejected!).findByRole("table")
    expect(within(changes).getByRole("row", { name: "Estado Pagado Borrador" })).toBeTruthy()
    expect(within(changes).getByRole("row", { name: "Clave Oculto Oculto" })).toBeTruthy()
  })

  test("agents read an action with its step and comment, and showing one with no changes fails with why", async () => {
    const timeline = await renderReviewed()
    await within(timeline).findByText("Ana Ruiz lo aprobó")
    const entry = agent.snapshot().find((item) => item.component === "resource-history" && !item.offPage)
    const items = entry?.items as { value: string; label: string }[]
    expect(items[0]?.label).toMatch(/^Ana Ruiz lo aprobó \(Finanzas\) · /u)
    expect(items[1]?.label).toMatch(/^Leo Gil lo rechazó \(Responsable\): Falta el recibo · /u)
    const ref = refOf("resource-history", "Historial de P-1")
    const nothing = await agent.act({ steps: [{ ref, action: "show", args: ["a4"] }] })
    expect(nothing.ok).toBe(false)
    expect(nothing.error?.message).toContain("No cambió ningún campo")
    const shown = await agent.act({ steps: [{ ref, action: "show", args: ["a3"] }] })
    expect(shown.ok, shown.error?.message).toBe(true)
    expect(await within(timeline).findByRole("table")).toBeTruthy()
  })

  test("agents read the entries, show one and load more; what can't run fails with why", async () => {
    render(
      <Layer>
        <ResourceHistory resource={ordersWith(historySource())} id={1} row={current} size={2} />
      </Layer>,
    )
    await screen.findByRole("button", { name: /Ana Ruiz/u })
    const components = agent
      .snapshot()
      .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")
    for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    const ref = refOf("resource-history", "Historial de P-1")
    const shown = await agent.act({ steps: [{ ref, action: "show", args: ["r3"] }] })
    expect(shown.ok, shown.error?.message).toBe(true)
    expect(await screen.findByRole("table")).toBeTruthy()
    const missing = await agent.act({ steps: [{ ref, action: "show", args: ["r9"] }] })
    expect(missing.ok).toBe(false)
    expect(parseActionRefusal(missing.error)).toMatchObject({ action: "show", kind: "unavailable" })
    expect(missing.error?.message).toContain("no hay ninguna entrada r9")
    const more = await agent.act({ steps: [{ ref, action: "loadMore" }] })
    expect(more.ok, more.error?.message).toBe(true)
    await screen.findByRole("button", { name: /creó el registro/u })
    const none = await agent.act({ steps: [{ ref, action: "loadMore" }] })
    expect(none.ok).toBe(false)
    expect(none.error?.message).toContain("no hay entradas más antiguas")
  })
})

describe("the resource blocks offer the history", () => {
  test("a row's menu opens it in a dialog, unless history={false}", async () => {
    const orders = ordersWith(historySource())
    render(
      <Layer>
        <ResourceTable resource={orders} />
      </Layer>,
    )
    fireEvent.click(await screen.findByRole("button", { name: "Acciones de P-1" }))
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ver historial" }))
    const dialog = await screen.findByRole("dialog", { name: "Historial de P-1" })
    expect(await within(dialog).findByRole("button", { name: /Ana Ruiz/u })).toBeTruthy()
    cleanup()
    render(
      <Layer>
        <ResourceTable resource={orders} history={false} />
      </Layer>,
    )
    fireEvent.click(await screen.findByRole("button", { name: "Acciones de P-1" }))
    await screen.findByRole("menu")
    expect(screen.queryByRole("menuitem", { name: "Ver historial" })).toBeNull()
  })

  test("a resource without history, or a session refused it, gets no row action", async () => {
    const session = createSession({
      user: null,
      can: (use) => (use === ResourceAction.history ? refuse("no") : true),
    })
    for (const [resource, given] of [
      [ordersWith(undefined), undefined],
      [ordersWith(historySource()), session],
    ] as const) {
      render(
        <Layer session={given}>
          <ResourceTable resource={resource} />
        </Layer>,
      )
      fireEvent.click(await screen.findByRole("button", { name: "Acciones de P-1" }))
      await screen.findByRole("menu")
      expect(screen.queryByRole("menuitem", { name: "Ver historial" })).toBeNull()
      cleanup()
    }
  })

  test("the record page shows the history, under a heading when it has no other tab, unless history={false}", async () => {
    const orders = ordersWith(historySource())
    render(
      <Layer path="/historyOrders/1">
        <ResourceDetail resource={orders} id={1} />
      </Layer>,
    )
    expect(await screen.findByRole("heading", { name: "Historial" })).toBeTruthy()
    expect(screen.queryByRole("tab")).toBeNull()
    expect(await screen.findByRole("group", { name: "Historial de P-1" })).toBeTruthy()
    cleanup()
    render(
      <Layer path="/historyOrders/1">
        <ResourceDetail resource={orders} id={1} history={false} />
      </Layer>,
    )
    await screen.findByRole("heading", { name: "P-1" })
    expect(screen.queryByText("Historial")).toBeNull()
  })

  test("the History tab has its own path: it opens there, and back and links reach it", async () => {
    const router = memoryRouter("/historyOrders/1")
    render(
      <Layer router={router}>
        <ResourceDetail
          resource={ordersWith(historySource())}
          id={1}
          tabs={[{ id: "notes", label: "Notas", content: () => <p>Sin notas</p> }]}
        />
      </Layer>,
    )
    fireEvent.click(await screen.findByRole("tab", { name: "Historial" }))
    expect(router.location().pathname).toBe("/historyOrders/1/history")
    expect(await screen.findByRole("group", { name: "Historial de P-1" })).toBeTruthy()
    fireEvent.click(screen.getByRole("tab", { name: "Notas" }))
    expect(router.location().pathname).toBe("/historyOrders/1")
    expect(await screen.findByText("Sin notas")).toBeTruthy()
    act(() => {
      router.navigate("/historyOrders/1/history")
    })
    expect(await screen.findByRole("tab", { name: "Historial", selected: true })).toBeTruthy()
    cleanup()
    render(
      <Layer path="/historyOrders/1/history">
        <ResourceDetail resource={ordersWith(historySource())} id={1} />
      </Layer>,
    )
    expect(await screen.findByRole("group", { name: "Historial de P-1" })).toBeTruthy()
  })

  test("the record page on the history path renders on the server and hydrates, the timeline on the client", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const orders = ordersWith(historySource())
    const page = () => (
      <Layer path="/historyOrders/1/history" client={client}>
        <ResourceDetail resource={orders} id={1} />
      </Layer>
    )
    render(page())
    await screen.findByRole("group", { name: "Historial de P-1" })
    cleanup()
    const html = renderToString(page())
    expect(html).toContain("Historial</h2>")
    const container = document.createElement("div")
    container.innerHTML = html
    document.body.append(container)
    const errors: unknown[] = []
    const root = await act(() =>
      hydrateRoot(container, page(), {
        onRecoverableError: (error) => {
          errors.push(error)
        },
      }),
    )
    expect(await within(container).findByRole("group", { name: "Historial de P-1" })).toBeTruthy()
    expect(errors).toEqual([])
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  test("a refused session on the history path gets the record's first tab", async () => {
    const session = createSession({
      user: null,
      can: (use) => (use === ResourceAction.history ? refuse("no") : true),
    })
    render(
      <Layer path="/historyOrders/1/history" session={session}>
        <ResourceDetail
          resource={ordersWith(historySource())}
          id={1}
          tabs={[{ id: "notes", label: "Notas", content: () => <p>Sin notas</p> }]}
        />
      </Layer>,
    )
    expect(await screen.findByText("Sin notas")).toBeTruthy()
    expect(screen.getByRole("heading", { name: "Notas" })).toBeTruthy()
    expect(screen.queryByText("Historial")).toBeNull()
  })

  test("a resource without history says so in the app's language", async () => {
    render(
      <DataLayer client={new QueryClient()} locale={defineLocale("es", { base: es })}>
        <ResourceHistory resource={ordersWith(undefined)} id={1} row={current} />
      </DataLayer>,
    )
    expect(await screen.findByText("este recurso no guarda historial")).toBeTruthy()
  })

  test("renders on the server without reading", () => {
    const source = historySource()
    const html = renderToString(
      <Layer>
        <ResourceHistory resource={ordersWith(source)} id={1} row={current} />
      </Layer>,
    )
    expect(html).toContain('data-slot="resource-history"')
    expect(html).toContain('aria-label="Historial de P-1"')
    expect(source.list).not.toHaveBeenCalled()
  })
})

const handle = (over: Partial<ResourceHistoryHandle> = {}): ResourceHistoryHandle => ({
  gate: () => undefined,
  refuseMore: () => undefined,
  loadMore: vi.fn(),
  refuseEntry: (entry) => (entry === "a" ? undefined : `no ${entry}`),
  show: vi.fn(),
  entries: () => [{ value: "a", label: "Alta · Ana" }],
  ...over,
})
describe("resourceHistory primitive", () => {
  test("server-renders like the browser", () => {
    checkServer(resourceHistory, { handle: handle() }, `<root aria-label="Historial"></root>`)
  })

  test("refuses with the handle's reason and lists the entries", async () => {
    const refused = handle({ gate: () => "No puedes ver el historial." })
    const view = mount(resourceHistory, { handle: refused }, `<root aria-label="Historial cerrado"></root>`)
    const step = await agent.act({
      steps: [{ ref: refOf("resource-history", "Historial cerrado"), action: "loadMore" }],
    })
    expect(step.ok).toBe(false)
    expect(step.error?.message).toContain("loadMore isn't available: No puedes ver el historial")
    expect(refused.loadMore).not.toHaveBeenCalled()
    view.unmount()
    const open = handle()
    const ready = mount(resourceHistory, { handle: open }, `<root aria-label="Historial abierto"></root>`)
    expect(agent.snapshot().find((entry) => entry.label === "Historial abierto")?.items).toEqual([
      { value: "a", label: "Alta · Ana" },
    ])
    const shown = await agent.act({
      steps: [{ ref: refOf("resource-history", "Historial abierto"), action: "show", args: ["a"] }],
    })
    expect(shown.ok, shown.error?.message).toBe(true)
    expect(open.show).toHaveBeenCalledWith("a")
    ready.unmount()
  })
})
