// Spec: @vitest-environment node

import { QueryClient } from "@tanstack/react-query"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { createControllerScope } from "../../src/controller/controller.ts"
import {
  choiceField,
  createSession,
  data,
  defineController,
  defineResource,
  defineValues,
  memoryService,
  numberField,
  textField,
  type ControllerScope,
  type Resource,
  type Session,
} from "../../src/index.ts"
import { createResourceList } from "../../src/react/list-controller.ts"
import { writesOf } from "../../src/core/service-writes.ts"

const InvoiceStatus = { open: "open", settled: "settled" } as const
type InvoiceStatus = (typeof InvoiceStatus)[keyof typeof InvoiceStatus]
const SplitMode = { even: "even", weighted: "weighted" } as const
type SplitMode = (typeof SplitMode)[keyof typeof SplitMode]

const invoiceSchema = z.object({
  id: z.number(),
  code: z.string(),
  amount: z.number(),
  status: z.enum(InvoiceStatus),
})
type Invoice = z.infer<typeof invoiceSchema>

function createInvoiceWorkbench(
  invoices: Resource<Invoice, number>,
  options: { client: QueryClient; session?: Session; autoStart?: boolean; scope?: ControllerScope },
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
          const chosen = page.rows.filter((row) => ids.includes(row.id))
          return {
            rows: page.rows,
            isLoading: page.isLoading,
            isFetching: page.isFetching,
            page: page.state.page,
            selected: ids,
            selectedTotal: chosen.reduce((sum, row) => sum + row.amount, 0),
            mode: mode.get(),
            canApprove: chosen.length > 0 && !page.isFetching,
          }
        },
        actions: {
          toggle: (id: number) => {
            selected.update((ids) => (ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]))
          },
          setMode: (next: SplitMode) => {
            mode.set(next)
          },
          setPage: (page: number) => {
            list.setState({ page })
          },
          approve: () =>
            ctx.track(async () => {
              const ids = selected.get()
              const signal = new AbortController().signal
              await Promise.all(
                ids.map((id) => writesOf(invoices.service).update(id, { status: InvoiceStatus.settled }, { signal })),
              )
              selected.set([])
              list.refetch()
            }),
        },
      }
    },
    { autoStart: options.autoStart, scope: options.scope },
  )
}

describe("defineController (pure Node, no DOM)", () => {
  test("manages lazy activation, referential stability, tracked async work and scope reset/dispose", async () => {
    expect(typeof document).toBe("undefined")
    const scope = createControllerScope()
    let activations = 0
    let cleanups = 0

    const counter = defineController(
      (ctx) => {
        const count = ctx.state(0)
        const label = ctx.state("idle")
        ctx.effect(() => {
          activations += 1
          return () => {
            cleanups += 1
          }
        })
        return {
          read: () => ({ count: count.get(), label: label.get() }),
          actions: {
            increment: () => count.update((value) => value + 1),
            rename: (next: string) => label.set(next),
            failAsync: () =>
              ctx.track(async () => {
                await Promise.resolve()
                throw new Error("boom")
              }),
          },
        }
      },
      { autoStart: false, scope },
    )

    expect(activations).toBe(0)
    expect(scope.size()).toBe(1)

    const initial = counter.getState()
    expect(initial).toEqual({ count: 0, label: "idle" })
    expect(counter.getState()).toBe(initial)

    const listener = vi.fn()
    const unsubscribe = counter.subscribe(listener)
    expect(activations).toBe(1)

    counter.actions.increment()
    expect(counter.getState()).toEqual({ count: 1, label: "idle" })
    expect(listener).toHaveBeenCalledTimes(1)

    counter.actions.rename("idle")
    expect(listener).toHaveBeenCalledTimes(1)

    await expect(counter.actions.failAsync()).rejects.toThrow("boom")
    await counter.settled()

    scope.reset()
    expect(counter.getState()).toEqual({ count: 0, label: "idle" })

    unsubscribe()
    expect(cleanups).toBe(1)

    scope.dispose()
    expect(scope.size()).toBe(0)
  })

  test("composes createResourceList and custom screen state in a non-CRUD workbench in pure Node", async () => {
    const rows: Invoice[] = [
      { id: 1, code: "INV-01", amount: 120, status: "open" },
      { id: 2, code: "INV-02", amount: 80, status: "open" },
      { id: 3, code: "INV-03", amount: 50, status: "open" },
    ]
    const invoices = defineResource("invoices", {
      one: "Invoice",
      other: "Invoices",
      service: memoryService<Invoice, number>(invoiceSchema, { rows }),
      title: (row) => row.code,
      fields: {
        id: data(z.number()),
        code: textField(),
        amount: numberField({ required: true }),
        status: choiceField(defineValues({ open: "Open", settled: "Settled" }), { required: true }),
      },
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const session = createSession({ user: { id: 1, name: "Ana" } })
    const scope = createControllerScope()

    const workbench = createInvoiceWorkbench(invoices, { client, session, scope })
    await workbench.settled()

    expect(workbench.getState().rows).toHaveLength(3)
    expect(workbench.getState().canApprove).toBe(false)

    workbench.actions.toggle(1)
    workbench.actions.toggle(2)
    workbench.actions.setMode(SplitMode.weighted)
    expect(workbench.getState().selectedTotal).toBe(200)
    expect(workbench.getState().mode).toBe(SplitMode.weighted)
    expect(workbench.getState().canApprove).toBe(true)

    const beforeApprove = workbench.getState()
    expect(workbench.getState()).toBe(beforeApprove)

    await workbench.actions.approve()
    await workbench.settled()
    expect(workbench.getState().selected).toEqual([])
    expect(workbench.getState().selectedTotal).toBe(0)
    expect(workbench.getState().rows.filter((row) => row.status === InvoiceStatus.settled)).toHaveLength(2)

    workbench.actions.setPage(2)
    workbench.actions.toggle(3)
    scope.reset()
    await scope.settled()
    expect(workbench.getState().page).toBe(1)
    expect(workbench.getState().selected).toEqual([])
    expect(workbench.getState().mode).toBe(SplitMode.even)

    scope.dispose()
    expect(scope.size()).toBe(0)
    expect(
      client
        .getQueryCache()
        .getAll()
        .every((entry) => entry.getObserversCount() === 0),
    ).toBe(true)
  })
})
