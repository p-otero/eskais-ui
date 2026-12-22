import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { Component, type ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  ActionFailure,
  data,
  DecisionKind,
  defineAction,
  defineApp,
  defineResource,
  memoryService,
  numberField,
  PendingError,
} from "../../src/index.ts"
import { DataLayer, useAction } from "../../src/react/index.ts"
import { useDialogHost } from "../../src/react/index.ts"

const order = z.object({ id: z.number(), total: z.number() })
type Order = z.infer<typeof order>
type User = { id: number; permissions: readonly string[] }

const Permission = { ordersRefund: "orders.refund" } as const

function shop() {
  const orders = defineResource("host-orders", {
    one: "Order",
    other: "Orders",
    service: memoryService(order, { rows: [{ id: 1, total: 40 }] }),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      total: numberField({ required: true }),
    },
  })
  const refunded: number[] = []
  const refund = defineAction(orders, {
    id: "hostOrders.refund",
    can: ({ has }) => has(Permission.ordersRefund),
    run: (row) => {
      refunded.push(row.id)
      return Promise.resolve(row.total)
    },
  })
  const remove = defineAction(orders, {
    id: "hostOrders.remove",
    confirm: { title: "Remove the order?" },
    run: (row) => Promise.resolve(row.id),
  })
  const broken = defineAction(orders, {
    id: "hostOrders.broken",
    run: (): Promise<void> => Promise.reject(new Error("The ledger is closed.")),
  })
  const held = defineAction(orders, {
    id: "hostOrders.held",
    run: (): Promise<void> => Promise.reject(new PendingError("A manager approves refunds over 1,000.")),
  })
  const app = defineApp({ resources: [orders], actions: [refund, remove, broken, held], permissions: Permission })
  return { app, refund, remove, broken, held, refunded }
}

function Host() {
  useDialogHost()
  return null
}

const clerk: User = { id: 2, permissions: [Permission.ordersRefund] }
const row: Order = { id: 1, total: 40 }

class Caught extends Component<{ children: ReactNode; onError: (error: Error) => void }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override componentDidCatch(error: Error) {
    this.props.onError(error)
  }
  override render() {
    return this.state.failed ? null : this.props.children
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe("useAction with no DataLayer", () => {
  test("decides and runs as the actor it's given", async () => {
    const { app, refund, refunded } = shop()
    const { result } = renderHook(() => useAction(refund, { on: row, as: app.as(clerk) }))
    expect(result.current.decision.kind).toBe(DecisionKind.allowed)
    let outcome: Awaited<ReturnType<typeof result.current.run>> | undefined
    await act(async () => {
      outcome = await result.current.run()
    })
    expect(outcome).toEqual({ ok: true, value: 40 })
    expect(refunded).toEqual([1])
  })

  test("refuses as someone without the permission", () => {
    const { app, refund } = shop()
    const { result } = renderHook(() => useAction(refund, { on: row, as: app.as({ id: 3, permissions: [] }) }))
    expect(result.current.decision.kind).toBe(DecisionKind.denied)
    expect(result.current.props.disabled).toBe(true)
  })
})

describe("an action that confirms needs a dialog host", () => {
  test("in development, mounting it with none fails with what to add", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const { app, remove } = shop()
    const errors: Error[] = []
    function Remove() {
      useAction(remove, { on: row })
      return null
    }
    render(
      <DataLayer app={app} user={clerk}>
        <Caught onError={(error) => errors.push(error)}>
          <Remove />
        </Caught>
      </DataLayer>,
    )
    await waitFor(() => {
      expect(errors[0]?.message).toMatch(/hostOrders\.remove asks before it runs.*<NavDialogs \/>/u)
    })
  })

  test("in production, a press with none refuses and says why in errorText, and never runs", async () => {
    vi.stubEnv("NODE_ENV", "production")
    const ran: number[] = []
    const { app } = shop()
    const remove = defineAction({
      id: "hostOrders.removeAll",
      confirm: { title: "Remove every order?" },
      run: () => {
        ran.push(1)
        return Promise.resolve()
      },
    })
    function Remove() {
      const action = useAction(remove)
      return (
        <>
          <button type="button" {...action.props}>
            Remove
          </button>
          <output>{action.errorText ?? ""}</output>
        </>
      )
    }
    render(
      <DataLayer app={app} user={clerk}>
        <Remove />
      </DataLayer>,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove" }))
      await Promise.resolve()
    })
    expect(ran).toEqual([])
    expect(screen.getByRole("status").textContent).toMatch(/asks before it runs/u)
  })

  test("a host rendered after it, in the same commit, is enough", async () => {
    const { app, remove } = shop()
    const errors: Error[] = []
    const { result } = renderHook(() => useAction(remove, { on: row }), {
      wrapper: ({ children }) => (
        <DataLayer app={app} user={clerk}>
          <Caught onError={(error) => errors.push(error)}>
            {children}
            <Host />
          </Caught>
        </DataLayer>
      ),
    })
    await act(() => Promise.resolve())
    expect(errors).toEqual([])
    expect(result.current.decision.kind).toBe(DecisionKind.allowed)
  })
})

describe("a failure with no ToastStack", () => {
  test("still comes back typed, and tells the developer in the console", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const { app, broken } = shop()
    const { result } = renderHook(() => useAction(broken, { on: row }), {
      wrapper: ({ children }) => (
        <DataLayer app={app} user={clerk}>
          {children}
        </DataLayer>
      ),
    })
    let outcome: Awaited<ReturnType<typeof result.current.run>> | undefined
    await act(async () => {
      outcome = await result.current.run()
    })
    expect(outcome).toMatchObject({ ok: false, reason: ActionFailure.unexpected })
    await waitFor(() => {
      expect(said.mock.calls.some(([text]) => String(text).includes("<ToastStack />"))).toBe(true)
    })
  })
})

describe("a call the backend holds for a person", () => {
  test("comes back pending with its reason through the hook", async () => {
    const { app, held } = shop()
    const { result } = renderHook(() => useAction(held, { on: row }), {
      wrapper: ({ children }) => (
        <DataLayer app={app} user={clerk}>
          {children}
        </DataLayer>
      ),
    })
    let outcome: Awaited<ReturnType<typeof result.current.run>> | undefined
    await act(async () => {
      outcome = await result.current.run()
    })
    expect(outcome).toMatchObject({
      ok: false,
      reason: ActionFailure.pending,
      message: "A manager approves refunds over 1,000.",
    })
  })
})

describe("a notice with nowhere to show", () => {
  test("a 202 pressed through props warns the developer that nobody saw it", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined)
    const { app, held } = shop()
    function Held() {
      const action = useAction(held, { on: row })
      return (
        <button type="button" {...action.props}>
          Hold
        </button>
      )
    }
    render(
      <DataLayer app={app} user={clerk}>
        <Held />
      </DataLayer>,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Hold" }))
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(
        warned.mock.calls.some(
          ([text]) => String(text).includes("<ToastStack />") && String(text).includes("A manager approves"),
        ),
      ).toBe(true)
    })
  })
})
