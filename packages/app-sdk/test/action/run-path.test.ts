import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  ActionFailure,
  data,
  defineAction,
  defineApp,
  defineResource,
  memoryService,
  numberField,
  ServiceErrorKind,
  TargetKind,
  textField,
  Oversight,
} from "../../src/index.ts"
import { defineAudit, memoryAuditSink } from "../../src/entry/history.ts"
import { AgentPolicy, DecisionKind, ErrorReason } from "../../src/core/constants.ts"
import { ActionRefusedError, approvalDecision, PendingError } from "../../src/core/decision.ts"
import { failedRun } from "../../src/action/failed-run.ts"

const order = z.object({ id: z.number(), state: z.string() })
type Order = z.infer<typeof order>
const orders = defineResource("orders", {
  one: "Order",
  other: "Orders",
  service: memoryService(order),
  title: (row) => row.state,
  fields: {
    id: data(z.number()),
    state: textField(),
  },
})

const paid: Order = { id: 1, state: "paid" }
const open: Order = { id: 2, state: "open" }

function refundOf(run = vi.fn(() => Promise.resolve("refunded"))) {
  const refund = defineAction(orders, {
    id: "orders.refund",
    input: {
      amount: numberField({ required: true, schema: z.number().positive() }),
    },
    can: ({ row }) => row?.state === "paid" || { allowed: false, reason: "Only paid orders refund." },
    run,
    agent: AgentPolicy.ask,
  })
  return { refund, run }
}

describe("one way to run, safe inside", () => {
  test("an input its schema rejects is a field error, and nothing is sent", async () => {
    const { refund, run } = refundOf()
    const me = defineApp({ actions: [refund] }).as(null)
    const result = await me.run(refund, { on: paid, input: { amount: -5 } })
    expect(result).toMatchObject({
      ok: false,
      reason: ActionFailure.invalid,
      fields: { amount: expect.any(String) as unknown },
      error: { kind: ServiceErrorKind.validation, fields: [{ path: "amount" }] },
    })
    expect(run).not.toHaveBeenCalled()
  })

  test("the action's can applies to every run, as anonymous too, and check: false skips it with the audit saying so", async () => {
    const { refund, run } = refundOf()
    const sink = memoryAuditSink()
    const app = defineApp({ actions: [refund], audit: defineAudit({ sink }) })
    const refused = await app.as(null).run(refund, { on: open, input: { amount: 5 } })
    expect(refused).toMatchObject({ ok: false, reason: ActionFailure.denied, message: "Only paid orders refund." })
    expect(run).not.toHaveBeenCalled()
    const done = await app.as(null).run(refund, { on: open, input: { amount: 5 }, check: false })
    expect(done).toEqual({ ok: true, value: "refunded" })
    expect(sink.entries().map((entry) => entry.unchecked)).toEqual([true, undefined])
  })

  test("confirm is the person's dialog and makes an agent ask; agent says what an agent may do", () => {
    const { refund } = refundOf()
    expect(refund.agent).toBe(AgentPolicy.ask)
    expect(refund.confirmFor({ kind: TargetKind.row, row: paid })).toBeUndefined()
    const note = defineAction({ id: "notes.add", run: () => Promise.resolve() })
    expect(note.agent).toBeUndefined()
    expect(note.confirm).toBeUndefined()
    const wipe = defineAction({ id: "notes.wipe", confirm: true, run: () => Promise.resolve() })
    expect([wipe.agent, wipe.confirm]).toEqual([AgentPolicy.ask, {}])
    const guarded = defineAction({
      id: "notes.purge",
      confirm: true,
      agent: AgentPolicy.never,
      run: () => Promise.resolve(),
    })
    expect([guarded.agent, guarded.confirm]).toEqual([AgentPolicy.never, {}])
  })
})

test("pending is the backend's 202 alone: a step waiting for its person's confirmation is refused, needs-approval", () => {
  const error = { kind: ServiceErrorKind.forbidden, reason: ErrorReason.forbidden, message: "x", retryable: false }
  const waiting = new ActionRefusedError(
    "orders.refund",
    approvalDecision([{ kind: Oversight.confirm, reason: "Confirm it." }]),
  )
  expect(failedRun(waiting, error, "Confirm it.")).toMatchObject({
    ok: false,
    reason: ActionFailure.denied,
    decision: { kind: DecisionKind.needsApproval },
  })
  expect(failedRun(new PendingError("A manager approves it."), error, "")).toMatchObject({
    reason: ActionFailure.pending,
    message: "A manager approves it.",
  })
})
