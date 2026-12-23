import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  data,
  defineAction,
  defineApp,
  defineBulkAction,
  defineErrors,
  defineResource,
  DialogKind,
  FeedbackPlace,
  httpServiceError,
  memoryRouter,
  memoryService,
  numberField,
  PendingError,
  ServiceFailure,
  textField,
  type AnyApp,
} from "../../src/index.ts"
import {
  DataLayer,
  runActionNow,
  useAction,
  useActionForm,
  useDataLayer,
  useRowActions,
  type Notice,
} from "../../src/react/index.ts"

afterEach(cleanup)

const order = z.object({ id: z.number(), status: z.string() })
type Order = z.infer<typeof order>
const open: Order = { id: 1, status: "open" }

function setup(app: AnyApp, rows: Order[] = [{ id: 1, status: "open" }]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = memoryRouter("/orders")
  const notices: Notice[] = []
  const errors = defineErrors({ retry: { attempts: 0 } })
  const notify = (notice: Notice) => {
    notices.push(notice)
  }
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer app={app} client={client} router={router} errors={errors} notify={notify}>
        {children}
      </DataLayer>
    )
  }
  return { client, router, notices, Wrapper, rows }
}

function grabLayer(Wrapper: (props: { children: ReactNode }) => ReactNode) {
  let layer: ReturnType<typeof useDataLayer> | undefined
  function Grab() {
    layer = useDataLayer()
    return null
  }
  render(
    <Wrapper>
      <Grab />
    </Wrapper>,
  )
  return layer!
}

function ordersOf(rows: Order[]) {
  return defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: memoryService(order, { rows }),
    title: (row) => row.status,
    fields: {
      id: data(z.number()),
      status: textField(),
    },
  })
}

describe("an action's success and error", () => {
  test("an action that says nothing shows the app's message, and the catalog's Done without one", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const close = defineAction(orders, { id: "orders.close", run: () => Promise.resolve() })
    const plain = setup(defineApp({ resources: [orders], actions: [close] }))
    const { result } = renderHook(() => useAction(close, { on: open }), { wrapper: plain.Wrapper })
    await act(() => result.current.run())
    expect(plain.notices.at(-1)).toMatchObject({ tone: "success", title: "Done" })
    const worded = setup(
      defineApp({ resources: [orders], actions: [close], feedback: { success: { message: "Saved." } } }),
    )
    const again = renderHook(() => useAction(close, { on: open }), { wrapper: worded.Wrapper })
    await act(() => again.result.current.run())
    expect(worded.notices.at(-1)).toMatchObject({ tone: "success", title: "Saved." })
  })

  test("a reply that throws doesn't fail the run nor run it again: the generic message shows, and it's reported", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const run = vi.fn(() => Promise.resolve())
    const close = defineAction(orders, {
      id: "orders.close",
      run,
      success: () => {
        throw new Error("a typo in the reply")
      },
    })
    const { Wrapper, notices } = setup(defineApp({ resources: [orders], actions: [close] }))
    const reported = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const { result } = renderHook(() => useAction(close, { on: open }), { wrapper: Wrapper })
    const outcome = await act(() => result.current.run())
    expect(outcome.ok).toBe(true)
    expect(run).toHaveBeenCalledTimes(1)
    expect(notices.at(-1)).toMatchObject({ tone: "success", title: "Done" })
    expect(reported).toHaveBeenCalled()
    reported.mockRestore()
  })

  test("the replies run once per run, also for a press that joins the run already going", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const { promise: released, resolve: release } = Promise.withResolvers<undefined>()
    const said = vi.fn(() => "Closed.")
    const close = defineAction(orders, { id: "orders.close", run: () => released, success: said })
    const { Wrapper, notices } = setup(defineApp({ resources: [orders], actions: [close] }))
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useAction(close, { on: open, onSuccess }), { wrapper: Wrapper })
    await act(async () => {
      const first = result.current.run()
      const second = result.current.run()
      release(undefined)
      await Promise.all([first, second])
    })
    expect(said).toHaveBeenCalledTimes(1)
    expect(notices.filter((notice) => notice.title === "Closed.")).toHaveLength(1)
    expect(onSuccess).toHaveBeenCalledTimes(1)
  })

  test("a row menu's item and runActionNow give the reply the row and call it once", async () => {
    const rows = [{ id: 1, status: "open" }]
    const orders = ordersOf(rows)
    const said = vi.fn((_result: void, { row }: { row: Order }) => `Order ${String(row.id)} closed.`)
    const close = defineAction(orders, { id: "orders.close", run: () => Promise.resolve(), success: said })
    const { Wrapper, notices, client } = setup(defineApp({ resources: [orders], actions: [close] }))
    const onSuccess = vi.fn()
    const menu = renderHook(
      () =>
        useRowActions(orders, rows[0]!, [close], {
          onSuccess,
          notify: (notice) => {
            notices.push(notice)
          },
        }),
      { wrapper: Wrapper },
    )
    await act(async () => {
      await menu.result.current.items.find((item) => item.id === close.id)?.props.onClick()
    })
    expect(notices.at(-1)).toMatchObject({ title: "Order 1 closed." })
    expect(said).toHaveBeenCalledTimes(1)
    expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ id: close.id }))
    const layer = grabLayer(Wrapper)
    const seen: Notice[] = []
    await runActionNow(close, {
      on: rows[0],
      client,
      layer,
      notify: (notice) => {
        seen.push(notice)
      },
    })
    expect(seen).toMatchObject([{ title: "Order 1 closed." }])
    expect(said).toHaveBeenCalledTimes(2)
  })

  test("an app's headless run never calls them", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const success = vi.fn(() => "Closed.")
    const error = vi.fn(() => "Failed.")
    const close = defineAction(orders, { id: "orders.close", run: () => Promise.resolve(), success, error })
    const app = defineApp({ resources: [orders], actions: [close] })
    expect(await app.as({ id: "u1" }).run(close, { on: open })).toMatchObject({ ok: true })
    expect(success).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  test("a 202 is neither: its pending notice stays, and no reply or screen callback runs", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const success = vi.fn(() => "Closed.")
    const error = vi.fn(() => "Failed.")
    const close = defineAction(orders, {
      id: "orders.close",
      run: (): Promise<void> => Promise.reject(new PendingError("A manager decides.")),
      success,
      error,
    })
    const { Wrapper, notices } = setup(defineApp({ resources: [orders], actions: [close] }))
    const onSuccess = vi.fn()
    const onError = vi.fn()
    const { result } = renderHook(() => useAction(close, { on: open, onSuccess, onError }), { wrapper: Wrapper })
    await act(() => result.current.run())
    expect(notices.at(-1)).toMatchObject({ tone: "warning", title: "A manager decides." })
    expect([success, error, onSuccess, onError].map((call) => call.mock.calls.length)).toEqual([0, 0, 0, 0])
  })

  test("a failure words its notice by status or code, and calls onError with the error", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const close = defineAction(orders, {
      id: "orders.close",
      run: (): Promise<void> => Promise.reject(new ServiceFailure(httpServiceError(409, {}))),
      error: { 409: (failed, { row }) => `Order ${String(row.id)} changed (${String(failed.status)}).` },
    })
    const { Wrapper, notices } = setup(defineApp({ resources: [orders], actions: [close] }))
    const onError = vi.fn()
    const { result } = renderHook(() => useAction(close, { on: open, onError }), { wrapper: Wrapper })
    const outcome = await act(() => result.current.run())
    expect(outcome).toMatchObject({ ok: false, reason: 409 })
    expect(notices.at(-1)).toMatchObject({ tone: "error", title: "Order 1 changed (409)." })
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ id: close.id }))
  })

  test("a bulk run keeps its failed rows' summary, and a done one gives success the BulkResult", async () => {
    const rows = [
      { id: 1, status: "open" },
      { id: 2, status: "open" },
    ]
    const orders = ordersOf(rows)
    let failing = true
    const closeAll = defineBulkAction(orders, {
      id: "orders.closeAll",
      batch: (picked) =>
        Promise.resolve({
          succeeded: failing ? picked.slice(0, 1) : picked,
          failed: failing ? [{ row: picked[1]!, error: { reason: "server", message: "No." } }] : [],
        }),
      success: (result) => `${String(result.succeeded.length)} closed.`,
    })
    const { Wrapper, notices } = setup(defineApp({ resources: [orders], actions: [closeAll] }))
    const { result } = renderHook(() => useAction(closeAll, { on: rows }), { wrapper: Wrapper })
    await act(() => result.current.run())
    expect(notices.at(-1)).toMatchObject({ tone: "warning" })
    failing = false
    await act(() => result.current.run())
    expect(notices.at(-1)).toMatchObject({ tone: "success", title: "2 closed." })
  })

  test("Undo stays on the generic success notice", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const close = defineAction(orders, {
      id: "orders.close",
      run: () => Promise.resolve(),
      undo: () => Promise.resolve(),
    })
    const { Wrapper, notices } = setup(defineApp({ resources: [orders], actions: [close] }))
    const { result } = renderHook(() => useAction(close, { on: open }), { wrapper: Wrapper })
    await act(() => result.current.run())
    expect(notices.at(-1)).toMatchObject({ title: "Done", action: { label: "Undo" } })
  })

  test("a form keeps field errors on its fields and tells nothing a toast would repeat", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const rename = defineAction(orders, {
      id: "orders.rename",
      input: {
        name: textField(),
      },
      run: (_row, input): Promise<void> =>
        Promise.reject(
          new ServiceFailure(
            input.name === "Ana"
              ? httpServiceError(422, { errors: [{ field: "name", defaultMessage: "Taken." }] })
              : httpServiceError(500, {}),
          ),
        ),
      error: "Not renamed.",
    })
    const { Wrapper, notices } = setup(defineApp({ resources: [orders], actions: [rename] }))
    const onError = vi.fn()
    const { result } = renderHook(() => useActionForm(rename, { on: open, onError }), { wrapper: Wrapper })
    const outcome = await act(() => result.current.submit({ name: "Ana" }))
    expect(outcome).toMatchObject({ ok: false, fields: { name: "Taken." }, root: undefined })
    const broken = await act(() => result.current.submit({ name: "Eva" }))
    expect(broken).toMatchObject({ ok: false, root: "Not renamed." })
    expect(notices).toEqual([])
    expect(onError).toHaveBeenCalledTimes(2)
  })
})

describe("a reply's ways on", () => {
  test("navigate goes through the app's router", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const opening = defineAction(orders, {
      id: "orders.open",
      run: () => Promise.resolve(),
      success: (_result, { row, navigate }) => {
        navigate(`/orders/${String(row.id)}`)
        return false
      },
    })
    const { Wrapper, router, notices } = setup(defineApp({ resources: [orders], actions: [opening] }))
    const { result } = renderHook(() => useAction(opening, { on: open }), { wrapper: Wrapper })
    await act(() => result.current.run())
    expect(router.entries.at(-1)).toBe("/orders/1")
    expect(notices).toEqual([])
  })

  test("run goes through the other action's own path: its can, its form and its confirmation", async () => {
    const orders = ordersOf([{ id: 1, status: "open" }])
    const refunded: number[] = []
    const locked = defineAction(orders, {
      id: "orders.locked",
      can: () => ({ allowed: false, reason: "Locked." }),
      run: () => Promise.resolve(),
    })
    const refund = defineAction(orders, {
      id: "orders.refund",
      input: {
        amount: numberField({ required: true }),
      },
      run: (row) => {
        refunded.push(row.id)
        return Promise.resolve()
      },
    })
    const archive = defineAction(orders, {
      id: "orders.archive",
      confirm: { title: "Archive it?" },
      run: (row) => {
        refunded.push(-row.id)
        return Promise.resolve()
      },
    })
    const next = { other: locked as typeof locked | typeof refund | typeof archive }
    const close = defineAction(orders, {
      id: "orders.close",
      run: () => Promise.resolve(),
      success: (_result, { row, run }) => {
        run(next.other, { on: row })
        return false
      },
    })
    const { Wrapper, notices } = setup(defineApp({ resources: [orders], actions: [close, locked, refund, archive] }))
    const hook = renderHook(() => ({ state: useAction(close, { on: open }), layer: useDataLayer() }), {
      wrapper: Wrapper,
    })
    const asked = vi.spyOn(hook.result.current.layer.dialogs, "action").mockResolvedValue(undefined)
    const confirmed = vi.spyOn(hook.result.current.layer.dialogs, "confirm").mockResolvedValue(true)
    const result = { current: { run: () => hook.result.current.state.run() } }
    await act(() => result.current.run())
    expect(notices.at(-1)).toMatchObject({ tone: "error", title: "Locked." })
    next.other = refund
    await act(() => result.current.run())
    expect(asked).toHaveBeenCalledWith(expect.objectContaining({ action: refund }))
    expect(refunded).toEqual([])
    next.other = archive
    await act(async () => {
      await result.current.run()
      await Promise.resolve()
    })
    expect(confirmed).toHaveBeenCalledWith(expect.objectContaining({ title: "Archive it?" }))
    await vi.waitFor(() => expect(refunded).toEqual([-1]))
    expect(DialogKind.action).toBe("action")
  })
})

test("the app's error place shows a failure in the page instead of a toast", async () => {
  const orders = ordersOf([{ id: 1, status: "open" }])
  const close = defineAction(orders, {
    id: "orders.close",
    run: (): Promise<void> => Promise.reject(new ServiceFailure(httpServiceError(500, {}))),
  })
  const { Wrapper, notices } = setup(
    defineApp({ resources: [orders], actions: [close], feedback: { error: { place: FeedbackPlace.page } } }),
  )
  const { result } = renderHook(() => ({ state: useAction(close, { on: open }), layer: useDataLayer() }), {
    wrapper: Wrapper,
  })
  const shown = vi.spyOn(result.current.layer.feedback, "show")
  await act(() => result.current.state.run())
  expect(shown).toHaveBeenCalledWith(expect.objectContaining({ tone: "error" }), FeedbackPlace.page, close.id)
  expect(notices).toEqual([])
})
