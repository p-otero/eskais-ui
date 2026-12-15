import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { StrictMode } from "react"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, test } from "vitest"

import { ActionTargetKind, createControllerScope, createSession, defineAction } from "../../src/index.ts"
import { DataLayer, resourceDetailKey, useAction, useResource } from "../../src/react/index.ts"
import { sessionScope } from "../../src/session/scope.ts"
import { backoffice, CustomerStatus, type Customer } from "../fixtures.ts"

afterEach(() => {
  cleanup()
})

describe("useResource and useAction backed by defineController", () => {
  test("register in DataLayer.scope, survive StrictMode, and leave zero observers on unmount", async () => {
    const { customers, customerService } = backoffice({ count: 3 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    const scope = createControllerScope()
    const block = defineAction<Customer>({
      id: "customers.block-ui",
      label: "Block",
      resource: customers,
      run: async (target, _input, context) => {
        const id = target.kind === ActionTargetKind.row ? target.row.id : 1
        return customerService.update(id, { status: CustomerStatus.blocked }, { signal: context.signal })
      },
    })

    function CustomerCard() {
      const detail = useResource(customers, 1)
      const action = useAction(block, detail.row ? { kind: ActionTargetKind.row, row: detail.row } : undefined)
      return (
        <div>
          <span data-testid="name">{detail.row?.name ?? "loading"}</span>
          <span data-testid="status">{detail.row?.status ?? ""}</span>
          <button type="button" onClick={() => void action.run()}>
            Block
          </button>
        </div>
      )
    }

    const rendered = render(
      <StrictMode>
        <DataLayer client={client} session={session} scope={scope}>
          <CustomerCard />
        </DataLayer>
      </StrictMode>,
    )

    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe(CustomerStatus.active))
    expect(scope.size()).toBe(2)

    act(() => screen.getByRole("button", { name: "Block" }).click())
    await waitFor(() => expect(screen.getByTestId("status").textContent).toBe(CustomerStatus.blocked))

    rendered.unmount()
    expect(scope.size()).toBe(0)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })

  test("useResource renders prefetched record on SSR with renderToString and leaks zero observers", async () => {
    const { customers, customerService } = backoffice({ count: 3 })
    let getCalls = 0
    const tracked = {
      ...customers,
      service: {
        ...customerService,
        get: (id: number, context: Parameters<typeof customerService.get>[1]) => {
          getCalls += 1
          return customerService.get(id, context)
        },
      },
    }
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    await client.prefetchQuery({
      queryKey: resourceDetailKey(tracked, "1", sessionScope(session)),
      queryFn: ({ signal }) => tracked.service.get(1, { signal, session }),
    })
    expect(getCalls).toBe(1)

    function ServerDetail() {
      const detail = useResource(tracked, 1)
      return (
        <div>
          <span data-testid="loading">{String(detail.isLoading)}</span>
          <span data-testid="id">{String(detail.row?.id ?? -1)}</span>
        </div>
      )
    }

    const html = renderToString(
      <DataLayer client={client} session={session}>
        <ServerDetail />
      </DataLayer>,
    )

    expect(html).toContain('data-testid="loading">false<')
    expect(html).toContain('data-testid="id">1<')
    expect(getCalls).toBe(1)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })
})
