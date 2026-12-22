import { z } from "zod"

import { checkAction } from "../../src/entry/blocks.ts"
import { runGoverned } from "../../src/action/governed.ts"
import { describe, expect, expectTypeOf, test, vi } from "vitest"

import {
  ActionRefusedError,
  defineBulkAction,
  textField,
  ActionScope,
  TargetKind,
  createSession,
  defineAction,
  FeedbackPlace,
  ServiceErrorKind,
  type Action,
  type ActionTarget,
} from "../../src/index.ts"
import { Concurrency } from "../../src/core/constants.ts"
import { backoffice, CustomerStatus, failure } from "../fixtures.ts"
import { allowed, denied } from "../decisions.ts"

const none: ActionTarget<undefined> = { kind: TargetKind.none }

describe("defineAction", () => {
  test("defineAction<T>() names the row type with nothing that runs: no schema, no resource", async () => {
    type Ticket = { id: number; title: string }
    const ran: number[] = []
    const resolve = defineAction<Ticket>()({
      id: "tickets.resolve",
      run: (row, input: { done: boolean }) => {
        ran.push(row.id)
        return Promise.resolve(input.done)
      },
    })
    expectTypeOf(resolve).toEqualTypeOf<Action<Ticket, { done: boolean }, boolean>>()
    expect(resolve.scope).toBe(ActionScope.row)
    const row = { id: 7, title: "Printer jam" }
    await expect(runGoverned(resolve, { kind: TargetKind.row, row }, { done: true })).resolves.toBe(true)
    expect(ran).toEqual([7])
    const typeErrors = [
      // @ts-expect-error -- a request needs a resource's service to go through
      () => defineAction<Ticket>()({ id: "tickets.reopen", request: { path: "{id}/reopen" } }),
      // @ts-expect-error -- the same for a schema's rows
      () => defineAction(z.object({ id: z.number() }), { id: "tickets.reopen", request: { path: "{id}/reopen" } }),
    ]
    expect(typeErrors).toHaveLength(2)
    // Spec: with the row's type written by hand, the types can't tell a schema from a resource.
    expect(() =>
      defineAction<{ id: number }>(z.object({ id: z.number() }), { id: "a", request: { path: "x" } }),
    ).toThrow("no `resource` to send it through")
  })

  test("scope is one row or global, never a list or bulk: a selection is defineBulkAction", async () => {
    const { customers, customerService } = backoffice()
    const rows = customerService.rows().slice(0, 2)
    const typeErrors = [
      // @ts-expect-error -- a list of scopes is gone
      () => defineAction(customers, { id: "a", scope: [ActionScope.row], run: () => Promise.resolve() }),
      // @ts-expect-error -- ActionScope has no bulk
      () => defineAction(customers, { id: "b", scope: ActionScope.bulk, run: () => Promise.resolve() }),
    ]
    expect(typeErrors).toHaveLength(2)
    expect(Object.values(ActionScope)).toEqual([ActionScope.row, ActionScope.global])
    expect(() => typeErrors[0]!()).toThrow(/defineBulkAction/u)
    const touched: number[] = []
    const touch = defineBulkAction(customers, {
      id: "touch",
      each: (row) => {
        touched.push(row.id)
        return Promise.resolve()
      },
    })
    expect([touch.scope, touch.bulk]).toEqual([ActionScope.row, true])
    const one = await runGoverned(touch, { kind: TargetKind.row, row: rows[0]! })
    const both = await runGoverned(touch, { kind: TargetKind.rows, rows })
    expectTypeOf(both.succeeded).toEqualTypeOf<readonly (typeof rows)[number][]>()
    expect([one.succeeded.length, both.succeeded.length]).toEqual([1, 2])
    expect(touched).toEqual([rows[0]!.id, ...rows.map((row) => row.id)])
  })

  test("defineBulkAction<T>() runs a batch of the app's own before it has resources, with no request", async () => {
    type Invoice = { id: number }
    const paid: number[][] = []
    const pay = defineBulkAction<Invoice>()({
      id: "invoices.pay",
      batch: (rows) => {
        paid.push(rows.map((row) => row.id))
        return Promise.resolve()
      },
    })
    const result = await runGoverned(pay, { kind: TargetKind.rows, rows: [{ id: 1 }, { id: 2 }] })
    expect([paid, result.succeeded.length]).toEqual([[[1, 2]], 2])
    // @ts-expect-error -- a request needs a resource's service to go through
    expect(() => defineBulkAction<Invoice>()({ id: "invoices.close", request: { path: "close" } })).toBeDefined()
  })

  test("refuses a place given as its success's words, which a toast would show as the place's name", () => {
    expect(() =>
      defineAction({ id: "orders.quiet", run: () => Promise.resolve(), success: FeedbackPlace.silent }),
    ).toThrow(/`success`.*false/u)
    expect(() => defineAction({ id: "orders.quiet", run: () => Promise.resolve(), success: false })).not.toThrow()
  })

  test("checks its own can per row, with the session's permissions", () => {
    const { customers, customerService } = backoffice()
    const [first, second] = customerService.rows()
    const block = defineBulkAction(customers, {
      id: "customers.block",
      label: "Bloquear",
      input: {
        reason: textField({ required: true, minLength: 3 }),
      },
      confirm: { tone: "destructive" },
      can: ({ row, has }) =>
        row?.status === CustomerStatus.blocked
          ? { allowed: false, reason: "Ya está bloqueado." }
          : has("customers.block"),
      batch: async () => {},
    })
    expect([block.scope, block.bulk]).toEqual([ActionScope.row, true])
    expect(block.destructive).toBe(true)
    const blocked = { ...first!, status: CustomerStatus.blocked }
    const active = { ...second!, status: CustomerStatus.active }
    expect(checkAction(block, { kind: TargetKind.row, row: blocked })).toEqual(denied("Ya está bloqueado."))
    expect(checkAction(block, { kind: TargetKind.rows, rows: [active, blocked] })).toEqual(denied())
    const session = createSession({ user: null, permissions: ["customers.list"] })
    expect(
      checkAction(block, { kind: TargetKind.row, row: active }, { session, notAllowed: "No tienes permiso" }),
    ).toEqual(denied("No tienes permiso"))
    const allowedSession = createSession({ user: null, permissions: ["customers.block"] })
    expect(checkAction(block, { kind: TargetKind.row, row: active }, { session: allowedSession })).toEqual(allowed)
  })

  test("validates its input against the schema", async () => {
    const action = defineAction({
      id: "customers.block",
      label: "Bloquear",
      input: {
        reason: textField({ required: true, minLength: 3 }),
      },
      run: async () => {},
    })
    expect(await action.parseInput({ reason: "fraude" })).toEqual({ reason: "fraude" })
    const error = await failure(action.parseInput({ reason: "x" }))
    expect(error).toMatchObject({ kind: ServiceErrorKind.validation, fields: [{ path: "reason" }] })
  })

  test("block joins the same call and refuses another from the same caller, switch aborts the first, queue waits", async () => {
    const gate = Promise.withResolvers<void>()
    const signals: AbortSignal[] = []
    const make = (concurrency: Concurrency) =>
      defineAction<void, number>({
        id: `run.${concurrency}`,
        label: "Run",
        concurrency,
        run: async (_input, { signal }) => {
          signals.push(signal)
          await gate.promise
          return signals.length
        },
      })
    const blocking = make(Concurrency.block)
    const first = runGoverned(blocking, none)
    expect(runGoverned(blocking, none)).toBe(first)
    const other = await runGoverned(blocking, none, "again").catch((error: unknown) => error)
    expect(other).toBeInstanceOf(ActionRefusedError)
    expect(String(other)).toContain("it's already running")
    const bo = createSession({ user: "bo" })
    const theirs = runGoverned(blocking, none, undefined, { session: bo })
    await vi.waitFor(() => expect(blocking.running({ session: bo })).toBe(true))
    expect(blocking.running()).toBe(true)
    await vi.waitFor(() => expect(signals).toHaveLength(2))
    const switching = make(Concurrency.switch)
    void runGoverned(switching, none)
    void runGoverned(switching, none).catch(() => undefined)
    await vi.waitFor(() => expect(signals).toHaveLength(4))
    expect(signals.at(-2)?.aborted).toBe(true)
    const queued = make(Concurrency.queue)
    const order: number[] = []
    const a = runGoverned(queued, none).then(() => order.push(1))
    const b = runGoverned(queued, none).then(() => order.push(2))
    gate.resolve()
    await Promise.all([first, theirs, a, b])
    expect(order).toEqual([1, 2])
    expect(blocking.running()).toBe(false)
  })
})
