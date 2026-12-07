import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import { StrictMode, type ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import es from "../../locales/es.json"
import {
  appError,
  defineLive,
  defineLocale,
  defineResource,
  ErrorReason,
  LiveEventType,
  LiveStatus,
  memoryService,
  SortDirection,
  type LiveEvent,
  type LiveSink,
} from "../../src/index.ts"
import { DataLayer, useLive, useResource, useResourceList } from "../../src/react/index.ts"

const order = z.object({ id: z.number(), number: z.string(), total: z.number() })
type Order = z.infer<typeof order>

function fixture() {
  const service = memoryService(order, {
    rows: [
      { id: 1, number: "PO-1", total: 10 },
      { id: 2, number: "PO-2", total: 20 },
    ],
  })
  const orders = defineResource<Order>()({
    key: "orders",
    schema: order,
    service,
    defaultSort: [{ field: "id", direction: SortDirection.desc }],
  })
  const sinks: LiveSink<Order, number>[] = []
  const closed = vi.fn()
  const subscribe = vi.fn((sink: LiveSink<Order, number>) => {
    sinks.push(sink)
    return closed
  })
  const live = defineLive(orders, { subscribe, coalesce: 0, retry: { delay: () => 1000 }, timeout: 5000 })
  const emit = (events: LiveEvent<Order, number> | LiveEvent<Order, number>[]) => sinks.at(-1)?.emit(events)
  return { service, orders, live, subscribe, closed, sinks, emit }
}

const locale = defineLocale("es", { base: es })

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <StrictMode>
        <DataLayer client={client} locale={locale}>
          {children}
        </DataLayer>
      </StrictMode>
    )
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe("defineLive", () => {
  test("the deprecated connect opens a run as open does", () => {
    vi.useFakeTimers()
    const { live, subscribe } = fixture()
    const run = live.connect({ apply: () => {} })
    expect(subscribe).toHaveBeenCalledTimes(1)
    run.close()
    expect(run.getSnapshot().status).toBe(LiveStatus.closed)
  })

  test("is live once the source is ready, surfaces a failure, and subscribes again after its backoff", () => {
    vi.useFakeTimers()
    const { live, subscribe, sinks, closed } = fixture()
    const connection = live.open({ apply: () => {} })
    expect(connection.getSnapshot().status).toBe(LiveStatus.connecting)
    sinks[0]?.ready()
    expect(connection.getSnapshot().status).toBe(LiveStatus.live)
    sinks[0]?.fail(appError(ErrorReason.network))
    expect(connection.getSnapshot()).toMatchObject({ status: LiveStatus.error, error: { reason: ErrorReason.network } })
    expect(closed).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    expect(subscribe).toHaveBeenCalledTimes(2)
    sinks[1]?.emit([])
    expect(connection.getSnapshot()).toMatchObject({ status: LiveStatus.live, error: undefined })
    connection.close()
    expect(connection.getSnapshot().status).toBe(LiveStatus.closed)
  })

  test("a source that never connects fails with a timeout instead of staying connecting", () => {
    vi.useFakeTimers()
    const { live } = fixture()
    const connection = live.open({ apply: () => {} })
    vi.advanceTimersByTime(5000)
    expect(connection.getSnapshot()).toMatchObject({ status: LiveStatus.error, error: { reason: ErrorReason.timeout } })
    connection.close()
  })

  test("coming back online subscribes again at once", () => {
    vi.useFakeTimers()
    const { live, subscribe, sinks } = fixture()
    const connection = live.open({ apply: () => {} })
    sinks[0]?.fail(new TypeError("Failed to fetch"))
    window.dispatchEvent(new Event("online"))
    expect(subscribe).toHaveBeenCalledTimes(2)
    connection.close()
  })

  test("a source that throws while subscribing is an error, not a crash", () => {
    vi.useFakeTimers()
    const { orders } = fixture()
    const live = defineLive(orders, {
      subscribe: () => {
        throw new TypeError("No EventSource")
      },
    })
    const connection = live.open({ apply: () => {} })
    expect(connection.getSnapshot().status).toBe(LiveStatus.error)
    connection.close()
  })
})

describe("useLive", () => {
  test("components share one subscription, which closes after the last unmounts", async () => {
    const { live, subscribe, closed } = fixture()
    const client = new QueryClient()
    const first = renderHook(() => useLive(live), { wrapper: wrapperFor(client) })
    const second = renderHook(() => useLive(live), { wrapper: wrapperFor(client) })
    await waitFor(() => expect(subscribe).toHaveBeenCalledTimes(1))
    first.unmount()
    second.unmount()
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(1))
    expect(subscribe).toHaveBeenCalledTimes(1)
  })

  test("a change updates the row in place and a new row waits behind a held list", async () => {
    const { live, orders, service, emit } = fixture()
    const client = new QueryClient()
    const { result } = renderHook(
      () => ({ live: useLive(live), list: useResourceList(orders), one: useResource(orders, 1) }),
      { wrapper: wrapperFor(client) },
    )
    await waitFor(() => expect(result.current.list.rows.map((row) => row.number)).toEqual(["PO-2", "PO-1"]))
    act(() => emit({ type: LiveEventType.updated, row: { id: 1, number: "PO-1", total: 99 } }))
    expect(result.current.list.rows.find((row) => row.id === 1)?.total).toBe(99)
    expect(result.current.one.row?.total).toBe(99)
    expect(result.current.live.status).toBe(LiveStatus.live)
    const created = { id: 3, number: "PO-3", total: 30 }
    await service.create(created, { signal: new AbortController().signal })
    act(() => emit({ type: LiveEventType.created, row: created }))
    await waitFor(() => expect(result.current.list.newRows).toBe(1))
    expect(result.current.list.rows.map((row) => row.number)).toEqual(["PO-2", "PO-1"])
    act(() => result.current.list.showNewRows())
    expect(result.current.list.rows.map((row) => row.number)).toEqual(["PO-3", "PO-2", "PO-1"])
  })

  test("an id alone refreshes the record, and the failure is worded", async () => {
    const { live, orders, service, emit, sinks } = fixture()
    const client = new QueryClient()
    const { result } = renderHook(() => ({ live: useLive(live), one: useResource(orders, 2) }), {
      wrapper: wrapperFor(client),
    })
    await waitFor(() => expect(result.current.one.row?.total).toBe(20))
    await service.update(2, { total: 25 }, { signal: new AbortController().signal })
    act(() => emit({ type: LiveEventType.updated, id: 2 }))
    await waitFor(() => expect(result.current.one.row?.total).toBe(25))
    act(() => sinks.at(-1)?.fail(appError(ErrorReason.network)))
    expect(result.current.live.status).toBe(LiveStatus.error)
    expect(result.current.live.errorText).toBe(
      "No se ha podido conectar con el servidor. Comprueba la conexión y vuelve a intentarlo. Las actualizaciones en directo están en pausa. Reconectando…",
    )
  })
})
