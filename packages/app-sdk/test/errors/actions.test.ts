import { describe, expect, test, vi } from "vitest"

import {
  ActionTargetKind,
  defineAction,
  defineBulkAction,
  defineErrors,
  ErrorReason,
  failedTarget,
  httpServiceError,
  Idempotency,
  isBulkResult,
  ServiceErrorKind,
  ServiceFailure,
  type CallContext,
} from "../../src/index.ts"
import { backoffice, failure, type Customer } from "../fixtures.ts"

const errors = defineErrors({ retry: { delay: () => 0 } })
const offline = new TypeError("Failed to fetch")
const none = { kind: ActionTargetKind.none } as const

describe("actions through the error policy", () => {
  test("a plain action runs once on a network error; an idempotent one retries", async () => {
    const run = vi.fn((): Promise<void> => Promise.reject(offline))
    const pay = defineAction({ id: "orders.pay", run })
    expect(await failure(pay.execute(none, undefined, { errors }))).toMatchObject({ reason: ErrorReason.network })
    expect(run).toHaveBeenCalledTimes(1)
    let tries = 0
    const mark = defineAction({
      id: "orders.markPaid",
      idempotency: Idempotency.idempotent,
      run: () => (++tries < 2 ? Promise.reject(offline) : Promise.resolve("done")),
    })
    expect(await mark.execute(none, undefined, { errors })).toBe("done")
    expect(tries).toBe(2)
  })

  test("a keyed action keeps its key across retries and takes the submit's", async () => {
    const keys: (string | undefined)[] = []
    const charge = defineAction({
      id: "orders.charge",
      idempotency: Idempotency.key,
      run: (_target, _input, context: CallContext) => {
        keys.push(context.idempotencyKey)
        return keys.length < 3 ? Promise.reject(offline) : Promise.resolve()
      },
    })
    await charge.execute(none, undefined, { errors })
    expect(new Set(keys).size).toBe(1)
    keys.length = 0
    await charge.execute(none, undefined, { errors, idempotencyKey: "dialog-7" })
    expect(keys).toEqual(["dialog-7", "dialog-7", "dialog-7"])
  })

  test("a keyed action without a policy still sends a key", async () => {
    const seen: (string | undefined)[] = []
    const charge = defineAction({
      id: "orders.charge",
      idempotency: Idempotency.key,
      run: (_target, _input, context: CallContext) => {
        seen.push(context.idempotencyKey)
        return Promise.resolve()
      },
    })
    await charge.execute(none)
    expect(seen[0]).toBeTypeOf("string")
  })
})

describe("defineBulkAction", () => {
  test("reports each row, and retrying the failed ones keeps their keys", async () => {
    const { customers, customerService } = backoffice()
    const rows = customerService.rows().slice(0, 4)
    const declined = new Set([rows[1]!.id, rows[3]!.id])
    const keys = new Map<number, string | undefined>()
    const refund = defineBulkAction<Customer>({
      id: "customers.refund",
      resource: customers,
      idempotency: Idempotency.key,
      each: (row, _input, context) => {
        keys.set(row.id, context.idempotencyKey)
        if (!declined.has(row.id)) return Promise.resolve()
        return Promise.reject(new ServiceFailure(httpServiceError(402, { code: "card_declined", detail: "Declined" })))
      },
    })
    const result = await refund.execute({ kind: ActionTargetKind.rows, rows }, undefined, { errors })
    expect(isBulkResult(result)).toBe(true)
    expect(result.succeeded.map((row) => row.id)).toEqual([rows[0]!.id, rows[2]!.id])
    expect(result.failed.map((entry) => [entry.row.id, entry.error.code])).toEqual([
      [rows[1]!.id, "card_declined"],
      [rows[3]!.id, "card_declined"],
    ])
    const first = new Map(keys)
    expect(first.get(rows[1]!.id)).toBe(`${result.idempotencyKey ?? ""}:${String(rows[1]!.id)}`)
    declined.clear()
    keys.clear()
    const retried = await refund.execute(failedTarget(result), undefined, {
      errors,
      idempotencyKey: result.idempotencyKey,
    })
    expect(retried.failed).toEqual([])
    expect([...keys.keys()]).toEqual([rows[1]!.id, rows[3]!.id])
    expect(keys.get(rows[3]!.id)).toBe(first.get(rows[3]!.id))
  })

  test("runs at most `parallel` rows at once and refuses a query target", async () => {
    let running = 0
    let most = 0
    const touch = defineBulkAction<number>({
      id: "touch",
      parallel: 2,
      each: async () => {
        running += 1
        most = Math.max(most, running)
        await new Promise((resolve) => setTimeout(resolve, 1))
        running -= 1
      },
    })
    const result = await touch.execute({ kind: ActionTargetKind.rows, rows: [1, 2, 3, 4, 5] })
    expect(result.succeeded).toHaveLength(5)
    expect(most).toBe(2)
    expect(
      await failure(touch.execute({ kind: ActionTargetKind.query, filter: {}, except: [] }, undefined)),
    ).toMatchObject({ kind: ServiceErrorKind.validation })
  })
})
