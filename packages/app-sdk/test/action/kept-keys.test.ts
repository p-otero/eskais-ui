import { QueryClient } from "@tanstack/query-core"
import { expect, test } from "vitest"
import { z } from "zod"

import {
  data,
  defineAction,
  defineApp,
  defineErrors,
  defineResource,
  Idempotency,
  memoryService,
  numberField,
} from "../../src/index.ts"
import { mutationOptionsOf } from "../../src/query/index.ts"
import { attemptAction } from "../../src/react/action-controller.ts"
import { resourceMutations } from "../../src/react/resource-mutations.ts"
import { englishLocale } from "../../src/i18n/app-locale.ts"
import { dataLabelsOf } from "../../src/i18n/labels.ts"
import { ServiceFailure } from "../../src/core/errors.ts"
import { serviceError } from "../../src/core/service-error.ts"
import { ServiceErrorKind } from "../../src/core/constants.ts"
import type { CallContext } from "../../src/core/contracts.ts"

const order = z.object({ id: z.number(), total: z.number() })
type Order = z.infer<typeof order>
const row: Order = { id: 1, total: 10 }

function lossy() {
  const keys: (string | undefined)[] = []
  let lost = false
  const write = (context: CallContext) => {
    keys.push(context.idempotencyKey)
    if (lost) return Promise.resolve(row)
    lost = true
    return Promise.reject(new ServiceFailure(serviceError(ServiceErrorKind.server, "Lost", { retryable: false })))
  }
  return { keys, write }
}

const errors = defineErrors({ retry: { attempts: 0 } })

function payOf(write: (context: CallContext) => Promise<Order>) {
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: memoryService(order),
    title: (record) => String(record.id),
    fields: {
      id: data(z.number()),
      total: numberField({ required: true }),
    },
  })
  return defineAction(orders, {
    id: "orders.pay",
    input: {
      amount: numberField({ required: true }),
    },
    idempotency: Idempotency.key,
    run: (_row, _input, context) => write(context),
  })
}

test("every run of a keyed action keeps its key after a failure, and a success or a changed input starts a new one", async () => {
  const backend = lossy()
  const pay = payOf(backend.write)
  const target = { kind: "row", row } as const
  const run = (amount: number) =>
    attemptAction(undefined, pay, target, { amount }, { session: undefined, errors }).catch(() => undefined)
  await run(25)
  await run(25)
  await run(25)
  await run(30)
  const [lost, again, after, changed] = backend.keys
  expect(again).toBe(lost)
  expect(after).not.toBe(again)
  expect(changed).not.toBe(after)
})

test("app.as(user).run and mutationOptionsOf keep a failed call's key", async () => {
  const backend = lossy()
  const pay = payOf(backend.write)
  const me = defineApp({ actions: [pay] }).as({ id: "ana" })
  await me.run(pay, { on: row, input: { amount: 25 } }).catch(() => undefined)
  await me.run(pay, { on: row, input: { amount: 25 } }).catch(() => undefined)
  expect(backend.keys[1]).toBe(backend.keys[0])

  const second = lossy()
  const mutation = mutationOptionsOf(payOf(second.write), { me })
  await mutation.mutationFn({ on: row, input: { amount: 25 } }).catch(() => undefined)
  await mutation.mutationFn({ on: row, input: { amount: 25 } })
  expect(second.keys[1]).toBe(second.keys[0])
})

test("a resource's keyed create sent again with the same values keeps its key", async () => {
  const backend = lossy()
  const service = memoryService<Order, number>(order)
  const orders = defineResource("orders", {
    one: "Order",
    other: "Orders",
    service: { ...service, create: (_body, context) => backend.write(context) },
    title: (record) => String(record.id),
    fields: {
      id: data(z.number()),
      total: numberField({ required: true }),
    },
    idempotency: { create: Idempotency.key },
  })
  const writes = resourceMutations(orders, {
    client: new QueryClient(),
    session: undefined,
    errors,
    audit: undefined,
    labels: dataLabelsOf(englishLocale()),
  })
  await writes.create({ total: 10 }).catch(() => undefined)
  await writes.create({ total: 10 })
  await writes.create({ total: 10 })
  expect(backend.keys[1]).toBe(backend.keys[0])
  expect(backend.keys[2]).not.toBe(backend.keys[1])
})
