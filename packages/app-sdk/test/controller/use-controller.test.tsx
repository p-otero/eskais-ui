import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test } from "vitest"
import { z } from "zod"

import {
  createSession,
  data as dataField,
  defineApp,
  defineController,
  defineResource,
  memoryService,
  numberField,
  textField,
  type Resource,
  type Session,
} from "../../src/index.ts"
import { listPage } from "../../src/entry/blocks.ts"
import { createResourceList } from "../../src/react/list-controller.ts"
import { DataLayer, useController } from "../../src/react/index.ts"
import { resourcePageKey } from "../../src/react/keys.ts"
import { useControllerSelector } from "../../src/react/hooks/use-controller.ts"
import { sessionScope } from "../../src/session/scope.ts"

afterEach(() => {
  cleanup()
})

const SplitMode = { even: "even", weighted: "weighted" } as const
type SplitMode = (typeof SplitMode)[keyof typeof SplitMode]

const invoiceSchema = z.object({
  id: z.number(),
  code: z.string(),
  amount: z.number(),
})
type Invoice = z.infer<typeof invoiceSchema>

function createWorkbench(
  invoices: Resource<Invoice, number>,
  options: { client: QueryClient; session?: Session; autoStart?: boolean },
) {
  return defineController(
    (ctx) => {
      const list = ctx.own(
        createResourceList(invoices, {
          client: options.client,
          session: options.session,
          autoStart: false,
        }),
      )
      const selected = ctx.state<number[]>([])
      const mode = ctx.state<SplitMode>(SplitMode.even)
      return {
        read: () => {
          const page = list.getState()
          const ids = selected.get()
          const total = page.rows.filter((row) => ids.includes(row.id)).reduce((sum, row) => sum + row.amount, 0)
          return {
            rows: page.rows,
            isLoading: page.isLoading,
            selected: ids,
            selectedTotal: total,
            mode: mode.get(),
          }
        },
        actions: {
          toggle: (id: number) =>
            selected.update((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id])),
          setMode: (next: SplitMode) => mode.set(next),
        },
      }
    },
    { autoStart: options.autoStart },
  )
}

function makeInvoices() {
  const rows: Invoice[] = [
    { id: 1, code: "INV-01", amount: 100 },
    { id: 2, code: "INV-02", amount: 45 },
  ]
  const service = memoryService<Invoice, number>(invoiceSchema, { rows })
  let calls = 0
  const invoices = defineResource("custom-invoices", {
    one: "Invoice",
    other: "Invoices",
    service: {
      ...service,
      list: (query, context) => {
        calls += 1
        return service.list(query, context)
      },
    },
    title: (row) => row.code,
    fields: {
      id: dataField(z.number()),
      code: textField(),
      amount: numberField({ required: true }),
    },
  })
  return { invoices, calls: () => calls }
}

describe("useController and useControllerSelector", () => {
  test("survives StrictMode double-mount, avoids unrelated selector re-renders, and cleans up observers", async () => {
    const { invoices } = makeInvoices()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    let modeRenders = 0

    function ModeBadge({ controller }: { controller: ReturnType<typeof createWorkbench> }) {
      modeRenders += 1
      const mode = useControllerSelector(controller, (state) => state.mode)
      return <span data-testid="mode">{mode}</span>
    }

    function Workbench() {
      const { state, actions, controller } = useController(({ autoStart }) =>
        createWorkbench(invoices, { client, session, autoStart }),
      )
      return (
        <div>
          <span data-testid="rows">{state.rows.length}</span>
          <span data-testid="total">{state.selectedTotal}</span>
          <ModeBadge controller={controller} />
          <button type="button" onClick={() => actions.toggle(1)}>
            Toggle 1
          </button>
          <button type="button" onClick={() => actions.setMode(SplitMode.weighted)}>
            Weighted mode
          </button>
        </div>
      )
    }

    const rendered = render(
      <StrictMode>
        <DataLayer client={client} app={defineApp()} user={session.user}>
          <Workbench />
        </DataLayer>
      </StrictMode>,
    )

    await waitFor(() => expect(screen.getByTestId("rows").textContent).toBe("2"))
    const rendersBeforeToggle = modeRenders

    act(() => screen.getByRole("button", { name: "Toggle 1" }).click())
    expect(screen.getByTestId("total").textContent).toBe("100")
    expect(modeRenders).toBe(rendersBeforeToggle + 2)

    const standalone = createWorkbench(invoices, { client, session, autoStart: false })
    let isolatedModeRenders = 0
    function IsolatedMode() {
      isolatedModeRenders += 1
      const mode = useControllerSelector(standalone, (state) => state.mode)
      return <span data-testid="iso-mode">{mode}</span>
    }
    const iso = render(<IsolatedMode />)
    expect(isolatedModeRenders).toBe(1)
    act(() => standalone.actions.toggle(1))
    expect(isolatedModeRenders).toBe(1)
    act(() => standalone.actions.setMode(SplitMode.weighted))
    expect(isolatedModeRenders).toBe(2)
    expect(screen.getByTestId("iso-mode").textContent).toBe(SplitMode.weighted)

    iso.unmount()
    rendered.unmount()
    standalone.dispose()
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })

  test("renders prefetched custom screen on SSR with renderToString and leaks zero observers or extra reads", async () => {
    const { invoices, calls } = makeInvoices()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    const query = { filter: {}, sort: invoices.defaultSort, size: 25, position: { page: 1 } }
    const queryKey = [...resourcePageKey(invoices, query), sessionScope(session)]

    await client.prefetchQuery({
      queryKey,
      queryFn: ({ signal }) => listPage(invoices, query, { signal, session }),
    })
    expect(calls()).toBe(1)

    function ServerWorkbench() {
      const { state } = useController(({ autoStart }) => createWorkbench(invoices, { client, session, autoStart }))
      return (
        <div>
          <span data-testid="loading">{String(state.isLoading)}</span>
          <span data-testid="count">{state.rows.length}</span>
          <span data-testid="mode">{state.mode}</span>
        </div>
      )
    }

    const html = renderToString(
      <DataLayer client={client} app={defineApp()} user={session.user}>
        <ServerWorkbench />
      </DataLayer>,
    )

    expect(html).toContain('data-testid="loading">false<')
    expect(html).toContain('data-testid="count">2<')
    expect(html).toContain('data-testid="mode">even<')
    expect(calls()).toBe(1)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })
})
