import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode, useState } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  createSession,
  data as dataField,
  defineApp,
  defineResource,
  memoryService,
  textField,
} from "../../src/index.ts"
import { listPage } from "../../src/entry/blocks.ts"
import { TotalKind } from "../../src/core/constants.ts"
import { createResourceList } from "../../src/react/list-controller.ts"
import { DataLayer, useResourceList } from "../../src/react/index.ts"
import { resourcePageKey } from "../../src/react/keys.ts"
import { sessionScope } from "../../src/session/scope.ts"
import { backoffice, CustomerStatus } from "../fixtures.ts"

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("useResourceList backed by createResourceList", () => {
  test("survives React StrictMode double-mount and leaves zero leaked observers on unmount", async () => {
    const { customers } = backoffice({ count: 12 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = { id: 1, name: "Ana" }

    function List() {
      const list = useResourceList(customers)
      return (
        <div>
          <span data-testid="count">{list.rows.length}</span>
          <span data-testid="page">{list.state.page}</span>
          <button type="button" onClick={() => list.setState({ size: 5, page: 2 })}>
            Next
          </button>
        </div>
      )
    }

    const view = render(
      <StrictMode>
        <DataLayer client={client} app={defineApp()} user={user}>
          <List />
        </DataLayer>
      </StrictMode>,
    )

    await waitFor(() => expect(screen.getByTestId("count").textContent).toBe("12"))
    act(() => screen.getByRole("button", { name: "Next" }).click())
    await waitFor(() => expect(screen.getByTestId("count").textContent).toBe("5"))
    expect(screen.getByTestId("page").textContent).toBe("2")

    view.unmount()
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((query) => query.getObserversCount() === 0),
    ).toBe(true)
  })

  test("renders prefetched data on SSR with renderToString and leaks zero observers or extra reads", async () => {
    const { customers, customerService } = backoffice({ count: 6 })
    let listCalls = 0
    const tracked = {
      ...customers,
      service: {
        ...customerService,
        list: (
          query: Parameters<typeof customerService.list>[0],
          context: Parameters<typeof customerService.list>[1],
        ) => {
          listCalls += 1
          return customerService.list(query, context)
        },
      },
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = { id: 1, name: "Ana" }
    const session = createSession({ user })
    const query = { filter: {}, sort: tracked.defaultSort, size: 25, position: { page: 1 } }
    const queryKey = [...resourcePageKey(tracked, query), sessionScope(session)]
    await client.prefetchQuery({
      queryKey,
      queryFn: ({ signal }) => listPage(tracked, query, { signal, session }),
    })
    expect(listCalls).toBe(1)

    function ServerList() {
      const list = useResourceList(tracked)
      return (
        <div>
          <span data-testid="loading">{String(list.isLoading)}</span>
          <span data-testid="total">{list.total.kind === TotalKind.exact ? list.total.value : -1}</span>
          <ul>
            {list.rows.map((row) => (
              <li key={row.id}>{row.name}</li>
            ))}
          </ul>
        </div>
      )
    }

    const html = renderToString(
      <DataLayer client={client} app={defineApp()} user={user}>
        <ServerList />
      </DataLayer>,
    )

    expect(html).toContain('data-testid="loading">false<')
    expect(html).toContain('data-testid="total">6<')
    expect(listCalls).toBe(1)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })

  test("ignores referentially new inline filter objects with the same values (no extra fetches or loops)", async () => {
    const { customers, customerService } = backoffice({ count: 10 })
    let listCalls = 0
    const tracked = {
      ...customers,
      service: {
        ...customerService,
        list: (
          query: Parameters<typeof customerService.list>[0],
          context: Parameters<typeof customerService.list>[1],
        ) => {
          listCalls += 1
          return customerService.list(query, context)
        },
      },
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const user = { id: 1, name: "Ana" }

    function FilteredList() {
      const [tick, setTick] = useState(0)
      const list = useResourceList(tracked, { filter: { status: CustomerStatus.active } })
      return (
        <div>
          <span data-testid="tick">{tick}</span>
          <span data-testid="rows">{list.rows.length}</span>
          <button type="button" onClick={() => setTick((value) => value + 1)}>
            Rerender
          </button>
        </div>
      )
    }

    render(
      <DataLayer client={client} app={defineApp()} user={user}>
        <FilteredList />
      </DataLayer>,
    )

    await waitFor(() => expect(Number(screen.getByTestId("rows").textContent)).toBeGreaterThan(0))
    expect(listCalls).toBe(1)

    act(() => screen.getByRole("button", { name: "Rerender" }).click())
    act(() => screen.getByRole("button", { name: "Rerender" }).click())
    expect(screen.getByTestId("tick").textContent).toBe("2")
    expect(listCalls).toBe(1)
  })

  test("stops polling timers on dispose in a browser environment", async () => {
    vi.useFakeTimers()
    const rowSchema = z.object({ id: z.number(), name: z.string() })
    type Row = z.infer<typeof rowSchema>
    let reads = 0
    const base = memoryService<Row, number>(rowSchema, { rows: [{ id: 1, name: "One" }] })
    const resource = defineResource("polled-browser", {
      one: "Row",
      other: "Rows",
      service: {
        ...base,
        list: (query, context) => {
          reads += 1
          return base.list(query, context)
        },
      },
      title: (row) => row.name,
      fields: {
        id: dataField(z.number()),
        name: textField(),
      },
      refresh: { interval: 5000 },
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const list = createResourceList(resource, { client })
    await vi.advanceTimersByTimeAsync(0)
    expect(reads).toBe(1)
    await vi.advanceTimersByTimeAsync(5000)
    expect(reads).toBe(2)

    list.dispose()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(reads).toBe(2)
  })
})
