import { describe, expect, test } from "vitest"
import { z } from "zod"

import {
  ActionScope,
  ActionTargetKind,
  Concurrency,
  createSession,
  defineAction,
  ServiceErrorKind,
  type ActionTarget,
} from "../../src/index.ts"
import { backoffice, CustomerStatus, failure, type Customer } from "../fixtures.ts"

const none: ActionTarget<Customer> = { kind: ActionTargetKind.none }

describe("defineAction", () => {
  test("checks its own can per row and the session's, by id", () => {
    const { customers, customerService } = backoffice()
    const [first, second] = customerService.rows()
    const block = defineAction<Customer, { reason: string }>({
      id: "customers.block",
      label: "Bloquear",
      resource: customers,
      scope: [ActionScope.row, ActionScope.bulk],
      input: z.object({ reason: z.string().min(3) }),
      confirm: { tone: "destructive" },
      can: (row) => (row?.status === CustomerStatus.blocked ? { allowed: false, reason: "Ya está bloqueado." } : true),
      run: async () => {},
    })
    expect(block.scopes).toEqual([ActionScope.row, ActionScope.bulk])
    expect(block.destructive).toBe(true)
    const blocked = { ...first!, status: CustomerStatus.blocked }
    const active = { ...second!, status: CustomerStatus.active }
    expect(block.check({ kind: ActionTargetKind.row, row: blocked })).toEqual({
      allowed: false,
      reason: "Ya está bloqueado.",
    })
    expect(block.check({ kind: ActionTargetKind.rows, rows: [active, blocked] })).toMatchObject({ allowed: false })
    const session = createSession({ user: null, can: (action) => action !== "customers.block" })
    expect(
      block.check({ kind: ActionTargetKind.row, row: active }, { session, notAllowed: "No tienes permiso" }),
    ).toEqual({
      allowed: false,
      reason: "No tienes permiso",
    })
  })

  test("validates its input against the schema", async () => {
    const action = defineAction<Customer, { reason: string }>({
      id: "customers.block",
      label: "Bloquear",
      input: z.object({ reason: z.string().min(3) }),
      run: async () => {},
    })
    expect(await action.parseInput({ reason: "fraude" })).toEqual({ reason: "fraude" })
    const error = await failure(action.parseInput({ reason: "x" }))
    expect(error).toMatchObject({ kind: ServiceErrorKind.validation, fields: [{ path: "reason" }] })
  })

  test("block refuses a second run, switch aborts the first, queue waits", async () => {
    const gate = Promise.withResolvers<void>()
    const signals: AbortSignal[] = []
    const make = (concurrency: Concurrency) =>
      defineAction<Customer, void, number>({
        id: `run.${concurrency}`,
        label: "Run",
        concurrency,
        run: async (_target, _input, { signal }) => {
          signals.push(signal)
          await gate.promise
          return signals.length
        },
      })
    const blocking = make(Concurrency.block)
    const first = blocking.execute(none)
    expect(blocking.running()).toBe(true)
    expect(await failure(blocking.execute(none))).toMatchObject({ kind: ServiceErrorKind.conflict })
    const switching = make(Concurrency.switch)
    void switching.execute(none)
    void switching.execute(none)
    expect(signals.at(-2)?.aborted).toBe(true)
    const queued = make(Concurrency.queue)
    const order: number[] = []
    const a = queued.execute(none).then(() => order.push(1))
    const b = queued.execute(none).then(() => order.push(2))
    gate.resolve()
    await Promise.all([first, a, b])
    expect(order).toEqual([1, 2])
    expect(blocking.running()).toBe(false)
  })
})
