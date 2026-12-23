import { QueryClient } from "@tanstack/react-query"
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, expectTypeOf, test, vi } from "vitest"
import { z } from "zod"

import {
  ActionFailure,
  data,
  defineAction,
  defineApp,
  defineBulkAction,
  defineErrors,
  defineResource,
  FeedbackPlace,
  memoryService,
  numberField,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  type ActionFailed,
  type ActionResult,
} from "../../src/index.ts"
import { DataLayer, NoticeTone, useAction, useFeedback } from "../../src/react/index.ts"
import { type Notify } from "../../src/react/index.ts"
import { createAppTest } from "../../src/testing/index.ts"

function FeedbackRegion() {
  return useFeedback().map((notice) => (
    <p key={notice.id} role={notice.tone === NoticeTone.error ? "alert" : "status"}>
      {notice.title}
    </p>
  ))
}

const Hold = { held: "held" } as const

const Answer = { quota: "quota", already: "already", coded: "coded", other: "other", ok: "ok" } as const
type Answer = (typeof Answer)[keyof typeof Answer]
const answers: { next: Answer } = { next: Answer.quota }

function answer(): Promise<{ id: string }> {
  if (answers.next === Answer.ok) return Promise.resolve({ id: "p1" })
  const status =
    answers.next === Answer.quota || answers.next === Answer.coded ? 409 : answers.next === Answer.already ? 422 : 500
  const code = answers.next === Answer.coded ? "team_frozen" : undefined
  return Promise.reject(
    new ServiceFailure(
      serviceError(ServiceErrorKind.server, "Request failed", {
        status,
        serverMessage: "The server's own words.",
        ...(code === undefined ? {} : { code }),
      }),
    ),
  )
}

const approveProject = defineAction({
  id: "projects.approve",
  error: {
    409: "The team has no approvals left this month.",
    422: "Someone approved it first.",
    team_frozen: "The team is frozen.",
  },
  success: "Project approved.",
  run: answer,
})

const app = defineApp({ actions: [approveProject], feedback: { error: { place: FeedbackPlace.page } } })

function layer(notify?: Notify, given = app) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const errors = defineErrors({ retry: { attempts: 0 } })
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer client={client} errors={errors} app={given} {...(notify ? { notify } : {})}>
        {children}
      </DataLayer>
    )
  }
}

type Reason = keyof typeof approveProject.errors

function words(result: ActionFailed<Reason>): string {
  switch (result.reason) {
    case ActionFailure.denied:
      return result.decision.reason
    case ActionFailure.pending:
      return "waiting"
    case ActionFailure.unreadable:
      return "done, unread"
    case approveProject.errors[409]:
      return "quota"
    case approveProject.errors[422]:
      return "already"
    case approveProject.errors.team_frozen:
      return "frozen"
    case ActionFailure.invalid:
      return Object.values(result.fields).join(" ")
    case ActionFailure.unexpected:
      return result.message
    default:
      return result satisfies never
  }
}

function missing(result: ActionFailed<Reason>): string {
  switch (result.reason) {
    case ActionFailure.denied:
    case ActionFailure.pending:
    case ActionFailure.invalid:
    case ActionFailure.unexpected:
    case approveProject.errors[409]:
    case approveProject.errors.team_frozen:
      return result.message
    default:
      // @ts-expect-error -- 422 is declared and not covered
      return result satisfies never
  }
}

function ApproveButton() {
  const approve = useAction(approveProject)
  return (
    <button type="button" {...approve.props}>
      Approve
    </button>
  )
}

describe("an action's error", () => {
  test("run resolves with the status or code it matched and its words, and never rejects", async () => {
    const { result } = renderHook(() => useAction(approveProject), { wrapper: layer() })
    answers.next = "quota"
    let outcome: ActionResult<{ id: string }, Reason> | undefined
    await act(async () => {
      outcome = await result.current.run()
    })
    expect(outcome).toMatchObject({
      ok: false,
      reason: approveProject.errors[409],
      message: "The team has no approvals left this month.",
    })
    expect(result.current.errorText).toBe("The team has no approvals left this month.")
    expect(words(outcome!.ok ? fail() : outcome!)).toBe("quota")
    answers.next = "other"
    await act(async () => {
      outcome = await result.current.run()
    })
    expect(outcome).toMatchObject({ ok: false, reason: ActionFailure.unexpected, message: "The server's own words." })
    expect(missing(outcome!.ok ? fail() : outcome!)).toBe("The server's own words.")
    answers.next = "ok"
    await act(async () => {
      outcome = await result.current.run()
    })
    expect(outcome).toEqual({ ok: true, value: { id: "p1" } })
    expectTypeOf(outcome!).toEqualTypeOf<ActionResult<{ id: string }, 409 | 422 | "team_frozen">>()
    // @ts-expect-error -- the value exists only once ok
    void outcome!.value
  })

  test("the backend's code wins over the status", async () => {
    const { result } = renderHook(() => useAction(approveProject), { wrapper: layer() })
    answers.next = "coded"
    const outcome = await act(() => result.current.run())
    expect(outcome).toMatchObject({ ok: false, reason: "team_frozen", message: "The team is frozen." })
  })

  test("a refusal is denied with its decision, before anything runs", async () => {
    const run = vi.fn(answer)
    const closed = defineAction({ id: "projects.close", can: () => false, run })
    const { result } = renderHook(() => useAction(closed), { wrapper: layer() })
    const outcome = await act(() => result.current.run())
    expect(outcome).toMatchObject({ ok: false, reason: ActionFailure.denied })
    expect(outcome.ok ? undefined : outcome.message).toBe(result.current.errorText)
    expect(run).not.toHaveBeenCalled()
  })

  test("the app's error place page is what useFeedback reads until a run goes through", async () => {
    render(
      <>
        <FeedbackRegion />
        <ApproveButton />
      </>,
      { wrapper: layer() },
    )
    answers.next = "already"
    fireEvent.click(screen.getByRole("button", { name: "Approve" }))
    expect((await screen.findByRole("alert")).textContent).toBe("Someone approved it first.")
    answers.next = "ok"
    fireEvent.click(screen.getByRole("button", { name: "Approve" }))
    expect((await screen.findByRole("status")).textContent).toBe("Project approved.")
    expect(screen.queryByRole("alert")).toBeNull()
  })

  test("a success goes to the DataLayer's notify as a toast", async () => {
    const notify = vi.fn<Notify>()
    const { result } = renderHook(() => useAction(approveProject), { wrapper: layer(notify) })
    answers.next = "ok"
    await act(() => result.current.run())
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ title: "Project approved." }))
  })

  test("an error's key can't be one of run's own reasons", () => {
    expect(() => defineAction({ id: "projects.bad", error: { denied: "No." }, run: () => Promise.resolve() })).toThrow(
      /run's own reasons/u,
    )
  })
})

describe("an action's replies stay in the types", () => {
  const order = z.object({ id: z.number(), total: z.number() })
  type Order = z.infer<typeof order>
  type Refund = { refunded: number }
  const orders = defineResource("orders", {
    one: "orders",
    other: "orders",
    service: memoryService(order),
    title: (row) => String(row.id),
    fields: {
      id: data(z.number()),
      total: numberField({ required: true }),
    },
  })

  test("explicit types without the fourth take status keys and no names; naming them keeps them", () => {
    const byStatus = defineAction<Order, { amount: number }, Refund>(orders, {
      id: "orders.refund",
      run: (row, input) => Promise.resolve({ refunded: Math.min(row.total, input.amount) }),
      success: (result, { row, input }) =>
        `${String(result.refunded)} of ${String(row.total)} (${String(input.amount)})`,
      error: { 409: "Already refunded.", 422: (error) => error.message },
    })
    expectTypeOf(byStatus.errors).toEqualTypeOf<{}>()
    const named = defineAction<Order, void, void, "quotaExceeded">(orders, {
      id: "orders.named",
      error: { quotaExceeded: "No quota." },
      run: () => Promise.resolve(),
    })
    expectTypeOf(named.errors).toEqualTypeOf<{ readonly quotaExceeded: "quotaExceeded" }>()
    const lost = () =>
      defineAction<Order>(orders, {
        id: "orders.lost",
        // @ts-expect-error -- name the error keys as the fourth type argument, or leave the type arguments out
        error: { quotaExceeded: "No quota." },
        run: () => Promise.resolve(),
      })
    expect(lost).toBeTypeOf("function")
  })

  test("inferred keys become run's reasons, from a resource and from a row type alone", () => {
    const fromResource = defineAction(orders, {
      id: "orders.cancel",
      run: () => Promise.resolve(),
      error: { 409: "Already cancelled.", order_shipped: "It shipped." },
    })
    expectTypeOf(fromResource.errors).toEqualTypeOf<{ readonly 409: 409; readonly order_shipped: "order_shipped" }>()
    expect(fromResource.errors).toEqual({ 409: 409, order_shipped: "order_shipped" })
    const fromType = defineAction<Order>()({
      id: "orders.hold",
      run: () => Promise.resolve(Hold.held),
      success: (result, { row }) => {
        expectTypeOf(result).toEqualTypeOf<typeof Hold.held>()
        expectTypeOf(row).toEqualTypeOf<Order>()
        return false
      },
      error: { on_hold: "Already held." },
    })
    expectTypeOf(fromType.errors).toEqualTypeOf<{ readonly on_hold: "on_hold" }>()
  })

  test("a reply that returns nothing doesn't compile, a global one has no row, a bulk one gets rows' result", () => {
    const typeErrors = [
      () =>
        defineAction({
          id: "projects.silent",
          run: () => Promise.resolve(),
          // @ts-expect-error -- a function returns its words or false
          success: () => {
            void 0
          },
        }),
    ]
    expect(typeErrors).toHaveLength(1)
    defineAction({
      id: "projects.global",
      run: () => Promise.resolve(),
      success: (_result, context) => {
        // @ts-expect-error -- a global action runs on no row
        void context.row
        return "Done."
      },
    })
    defineBulkAction(orders, {
      id: "orders.both",
      batch: () => Promise.resolve(),
      success: (_result, { row }) => {
        expectTypeOf(row).toExtend<Order | undefined>()
        expectTypeOf<undefined>().toExtend<typeof row>()
        return row === undefined ? "Orders done." : "Order done."
      },
    })
  })

  test("an app test's action, dialog and bulk run keep them, so a switch that misses one doesn't compile", async () => {
    const approve = defineAction({
      id: "projects.approve2",
      error: { 409: "No quota." },
      run: (input: { id: string }) => Promise.resolve(input.id),
    })
    const result = await createAppTest(defineApp({ actions: [approve] }))
      .action(approve)
      .run({ id: "1" })
    const reason = (failed: Exclude<typeof result, { ok: true }>) => {
      switch (failed.reason) {
        case ActionFailure.denied:
        case ActionFailure.pending:
        case ActionFailure.invalid:
        case ActionFailure.unexpected:
          return failed.message
        default:
          // @ts-expect-error -- 409 can arrive
          return failed satisfies never
      }
    }
    expect(result.ok || reason(result)).toBeTruthy()
  })
})

function fail(): never {
  throw new Error("expected a failure")
}
