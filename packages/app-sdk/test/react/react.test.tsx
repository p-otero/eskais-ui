import { QueryClient } from "@tanstack/react-query"
import { act, render, renderHook, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import {
  ActionFailure,
  DecisionKind,
  defineAction,
  defineApp,
  defineNav,
  ErrorReason,
  memoryRouter,
  navItem,
  resolveText,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  type ActionResult,
  type RouterAdapter,
} from "../../src/index.ts"
import { TargetKind } from "../../src/index.ts"
import { TotalKind } from "../../src/core/constants.ts"
import {
  DataLayer,
  useAction,
  useNav,
  useResource,
  useResourceCount,
  useResourceList,
  useResourceMutations,
  useView,
} from "../../src/react/index.ts"
import { backoffice, CustomerStatus, type Customer } from "../fixtures.ts"
import { spanish } from "../fixtures/locales.ts"
import { allowed } from "../decisions.ts"

function layer(router: RouterAdapter = memoryRouter("/customers")) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const user = { name: "Ana" }
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer locale={spanish} client={client} app={defineApp()} user={user} router={router}>
        {children}
      </DataLayer>
    )
  }
  return { client, wrapper, router }
}

const on = (row: Customer) => ({ on: row })

describe("../../src/react/index.ts", () => {
  test("useResourceList pages a resource and follows its own state", async () => {
    const { customers } = backoffice()
    const { wrapper } = layer()
    const { result } = renderHook(() => useResourceList(customers), { wrapper })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.rows).toHaveLength(25)
    expect(result.current.total).toEqual({ kind: TotalKind.exact, value: 40 })
    act(() => result.current.setState({ page: 2 }))
    await waitFor(() => expect(result.current.rows).toHaveLength(15))
  })

  test("a view drives the list and the URL", async () => {
    const { customers } = backoffice()
    const { wrapper, router } = layer()
    const { result } = renderHook(
      () => {
        const { view } = useView(customers)
        return { view, list: useResourceList(customers, { view }) }
      },
      { wrapper },
    )
    act(() => {
      result.current.view.setFilter("status", CustomerStatus.blocked)
    })
    await waitFor(() =>
      expect(result.current.list.rows.every((row) => row.status === CustomerStatus.blocked)).toBe(true),
    )
    expect(router.location().search).toBe("?status=blocked")
  })

  test("useResource reads a record, and mutations refresh every list", async () => {
    const { customers } = backoffice()
    const { wrapper } = layer()
    const { result } = renderHook(
      () => ({
        one: useResource(customers, 1),
        list: useResourceList(customers),
        write: useResourceMutations(customers),
      }),
      { wrapper },
    )
    await waitFor(() => expect(result.current.one.row?.id).toBe(1))
    await act(() => result.current.write.update(1, { name: "Aaa primero", status: CustomerStatus.blocked }))
    await waitFor(() => expect(result.current.list.rows[0]?.name).toBe("Aaa primero"))
    expect(result.current.one.row?.name).toBe("Aaa primero")
    await act(() => result.current.write.remove({ kind: TargetKind.ids, ids: [1] }))
    await waitFor(() => expect(result.current.list.total).toEqual({ kind: TotalKind.exact, value: 39 }))
  })

  test("useResource reports a missing record as not found", async () => {
    const { customers } = backoffice()
    const { wrapper } = layer()
    const { result } = renderHook(() => useResource(customers, 999), { wrapper })
    await waitFor(() => expect(result.current.error?.kind).toBe(ServiceErrorKind.notFound))
  })

  test("useAction updates optimistically, rolls back on failure and reports its permission", async () => {
    const { customers, customerService } = backoffice()
    const { wrapper } = layer()
    let fail = false
    const block = defineAction(customers, {
      id: "customers.block",
      label: "Bloquear",
      can: ({ row }) =>
        row?.status === CustomerStatus.blocked ? { allowed: false, reason: "Ya está bloqueado." } : true,
      optimistic: (row) => ({ ...row, status: CustomerStatus.blocked }),
      run: async (row) => {
        await Promise.resolve()
        if (fail) throw new ServiceFailure(serviceError(ServiceErrorKind.server, "Caído"))
        await customerService.update(
          row.id,
          { status: CustomerStatus.blocked },
          { signal: new AbortController().signal },
        )
      },
    })
    const target = customerService.rows().find((row) => row.status === CustomerStatus.active)!
    const { result } = renderHook(
      () => {
        const { view } = useView(customers)
        return { view, list: useResourceList(customers, { view }), action: useAction(block, { on: target }) }
      },
      { wrapper },
    )
    act(() => {
      result.current.view.setSearch(target.email)
    })
    await waitFor(() => expect(result.current.list.rows).toHaveLength(1))
    expect(result.current.action.decision).toEqual(allowed)
    fail = true
    await act(async () => {
      await result.current.action.run().catch(() => undefined)
    })
    expect(result.current.action.error?.message).toBe("Caído")
    expect(result.current.list.rows[0]?.status).toBe(CustomerStatus.active)
    fail = false
    await act(() => result.current.action.run())
    await waitFor(() => expect(result.current.list.rows[0]?.status).toBe(CustomerStatus.blocked))
  })

  test("useAction's run rejects a refusal with the tagged error and keeps it as the state's error", async () => {
    const { customers, customerService } = backoffice()
    const { wrapper } = layer()
    const block = defineAction(customers, {
      id: "customers.block",
      can: () => ({ allowed: false, reason: "Ya está bloqueado." }),
      run: () => Promise.resolve(),
    })
    const target = customerService.rows()[0]!
    const { result } = renderHook(() => useAction(block, { on: target }), { wrapper })
    let done: unknown = "pending"
    await act(async () => {
      done = await result.current.run()
    })
    expect(done).toMatchObject({ ok: false, reason: ActionFailure.denied, message: "Ya está bloqueado." })
    expect(result.current.decision.kind).toBe(DecisionKind.denied)
    expect(result.current.error).toMatchObject({ reason: ErrorReason.forbidden, message: "Ya está bloqueado." })
  })

  test("while a block action runs, the same call joins it and another target is refused, not answered with the first's", async () => {
    const { customers, customerService } = backoffice()
    const { wrapper } = layer()
    const finish: (() => void)[] = []
    const block = defineAction(customers, {
      id: "customers.block",
      run: (row) =>
        new Promise<number>((resolve) => {
          finish.push(() => resolve(row.id))
        }),
    })
    const [first, second] = customerService.rows()
    const { result } = renderHook(() => useAction(block), { wrapper })
    await act(async () => {
      const running = result.current.run(undefined, on(first!))
      const joined = result.current.run(undefined, on({ ...first!, name: "Redrawn" }))
      expect(await result.current.run(undefined, on(second!))).toMatchObject({ ok: false })
      expect(result.current.error?.message).toBe("ya se está ejecutando")
      await waitFor(() => expect(finish).toHaveLength(1))
      finish[0]!()
      expect(await running).toEqual({ ok: true, value: first!.id })
      expect(await joined).toEqual({ ok: true, value: first!.id })
    })
    expect(finish).toHaveLength(1)
    let next: Promise<ActionResult<number>> | undefined
    act(() => {
      next = result.current.run(undefined, on(second!))
    })
    await waitFor(() => expect(finish).toHaveLength(2))
    await act(async () => {
      finish[1]!()
      expect(await next).toEqual({ ok: true, value: second!.id })
    })
  })

  test("useResourceCount counts a filter", async () => {
    const { customers, customerService } = backoffice()
    const { wrapper } = layer()
    const blocked = customerService.rows().filter((row) => row.status === CustomerStatus.blocked).length
    const { result } = renderHook(() => useResourceCount(customers, { status: CustomerStatus.blocked }), { wrapper })
    await waitFor(() => expect(result.current.count).toBe(blocked))
  })

  test("useNav follows the router", () => {
    const { customers, countries } = backoffice()
    const router = memoryRouter("/customers/3")
    const nav = defineNav({ router, items: [navItem(customers), navItem(countries)] })
    const { wrapper } = layer(router)
    function Current() {
      const state = useNav(nav)
      return <p>{`${resolveText(state.current?.label, undefined) ?? ""} ${String(state.trail.length)}`}</p>
    }
    render(<Current />, { wrapper })
    expect(screen.getByText("Clientes 2")).toBeTruthy()
    act(() => router.navigate("/countries"))
    expect(screen.getByText("Países 1")).toBeTruthy()
  })

  test("hooks outside a DataLayer say so", () => {
    const { customers } = backoffice()
    expect(() => renderHook(() => useResource(customers, 1))).toThrow(/DataLayer/u)
  })
})
