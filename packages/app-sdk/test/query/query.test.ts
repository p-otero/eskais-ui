// Spec: @vitest-environment node

import { MutationObserver, QueryClient } from "@tanstack/query-core"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  ActionFailure,
  createSession,
  data,
  defineAction,
  defineApp,
  defineErrors,
  defineQuery,
  defineResource,
  Idempotency,
  memoryService,
  numberField,
  QueryAnswer,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  textField,
  ActionRefusedError,
  type CallContext,
} from "../../src/index.ts"
import { Aggregate, defineMetric } from "../../src/entry/features.ts"
import { ActionMutationError, mutationOptionsOf, queryOptionsOf } from "../../src/query/index.ts"
import { metricQuery } from "../../src/react/dashboard-controller.ts"

type Overview = { open: number }

const overviewSchema = z.object({ open: z.number() })

function overviewOf(answers: readonly (Overview | typeof QueryAnswer.unchanged)[]) {
  const read = vi.fn<(context: CallContext) => Promise<Overview | typeof QueryAnswer.unchanged>>()
  for (const answer of answers) read.mockResolvedValueOnce(answer)
  return {
    read,
    overview: defineQuery({
      key: ["overview"],
      read,
      schema: overviewSchema,
      refresh: { interval: 8_000, onFocus: true },
    }),
  }
}

const OrderState = { done: "done", open: "open" } as const

const flaky = () =>
  vi
    .fn((_input: unknown, _context: { idempotencyKey?: string | undefined }) => Promise.resolve("paid"))
    .mockRejectedValueOnce(new ServiceFailure(serviceError(ServiceErrorKind.network, "offline", { retryable: true })))

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })

describe("defineQuery", () => {
  test("reads its data under the app's key, and an unchanged answer keeps what the session read last", async () => {
    const { overview, read } = overviewOf([{ open: 3 }, QueryAnswer.unchanged])
    const me = defineApp().as(null)
    const options = queryOptionsOf(overview, { me })
    expect(options).toMatchObject({
      queryKey: ["overview", [null, null]],
      refetchInterval: 8_000,
      refetchOnWindowFocus: true,
    })
    const queries = client()
    expect(await queries.fetchQuery(options)).toEqual({ open: 3 })
    expect(await queries.fetchQuery({ ...options, staleTime: 0 })).toEqual({ open: 3 })
    expect(read).toHaveBeenCalledTimes(2)
    expect(read.mock.calls[0]?.[0]).toMatchObject({ session: me, signal: expect.any(AbortSignal) as unknown })
  })

  test("an unchanged answer with nothing read before, and data its schema refuses, fail", async () => {
    await expect(overviewOf([QueryAnswer.unchanged]).overview.load()).rejects.toThrow(/answered unchanged/)
    const wire: Overview = { open: 3 }
    Reflect.set(wire, "open", "many")
    await expect(overviewOf([wire]).overview.load()).rejects.toThrow(/schema refuses/)
  })

  test("a metric is a query of its value, under its resource's key", async () => {
    const order = z.object({ id: z.number(), total: z.number() })
    const rows = [
      { id: 1, total: 5 },
      { id: 2, total: 7 },
    ]
    const orders = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service: memoryService<{ id: number; total: number }, number>(order, { rows }),
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        total: numberField({ required: true }),
      },
    })
    const total = defineMetric(orders, { id: "total", aggregate: Aggregate.sum, field: "total" })
    expect(total.key).toEqual([...orders.queryKey, "metric", "total"])
    const value = await client().fetchQuery(queryOptionsOf(total, { me: defineApp().as(null) }))
    expect(value).toMatchObject({ id: "total", value: 12, count: 2 })
  })
})

describe("a query is each person's own", () => {
  test("two tenants never share a copy, and an unchanged answer reads the same person's last data", async () => {
    const seen: (string | undefined)[] = []
    const answers: (Overview | typeof QueryAnswer.unchanged)[] = [{ open: 1 }, { open: 2 }, QueryAnswer.unchanged]
    const overview = defineQuery<Overview>({
      key: ["overview"],
      read: ({ session }) => {
        seen.push(session?.tenant)
        return Promise.resolve(answers.shift() ?? QueryAnswer.unchanged)
      },
    })
    const app = defineApp()
    const queries = client()
    const fresh = { staleTime: 60_000 }
    const acme = await queries.fetchQuery({
      ...queryOptionsOf(overview, { me: app.as({ id: 1 }, { tenant: "acme" }) }),
      ...fresh,
    })
    const globex = await queries.fetchQuery({
      ...queryOptionsOf(overview, { me: app.as({ id: 2 }, { tenant: "globex" }) }),
      ...fresh,
    })
    expect([acme, globex, seen]).toEqual([{ open: 1 }, { open: 2 }, ["acme", "globex"]])
    expect(await overview.load({ session: app.as({ id: 1 }, { tenant: "acme" }) })).toEqual({ open: 1 })
    await queries.invalidateQueries({ queryKey: ["overview"] })
    expect(
      queries
        .getQueryCache()
        .findAll({ queryKey: ["overview"] })
        .every((query) => query.state.isInvalidated),
    ).toBe(true)
  })

  test("a run through mutationOptionsOf refreshes its resource's metrics and lists", async () => {
    const order = z.object({ id: z.number(), total: z.number() })
    const service = memoryService<{ id: number; total: number }, number>(order, { rows: [{ id: 1, total: 5 }] })
    const orders = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service,
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        total: numberField({ required: true }),
      },
    })
    const total = defineMetric(orders, { id: "total", aggregate: Aggregate.sum, field: "total" })
    const bump = defineAction(orders, {
      id: "orders.bump",
      run: async (row, _input, context) => {
        await service.update(row.id, { total: 50 }, context)
      },
    })
    const me = defineApp({ resources: [orders], actions: [bump] }).as({ id: 1 })
    const queries = client()
    const metric = queryOptionsOf(total, { me })
    expect(await queries.fetchQuery(metric)).toMatchObject({ value: 5 })
    await new MutationObserver(queries, mutationOptionsOf(bump, { me })).mutate({ on: 1 })
    expect(queries.getQueryState(metric.queryKey)?.isInvalidated).toBe(true)
    expect(await queries.fetchQuery(metric)).toMatchObject({ value: 50 })
  })
})

describe("a metric's one key", () => {
  test("a dashboard's tile and the app's own query read a metric under one key, so one request", async () => {
    const order = z.object({ id: z.number(), total: z.number() })
    const service = memoryService<{ id: number; total: number }, number>(order, { rows: [{ id: 1, total: 5 }] })
    const orders = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service,
      title: (row) => String(row.id),
      fields: {
        id: data(z.number()),
        total: numberField({ required: true }),
      },
    })
    const total = defineMetric(orders, { id: "total", aggregate: Aggregate.sum, field: "total" })
    const me = defineApp({ resources: [orders] }).as({ id: 1 })
    const session = createSession({ user: { id: 1 } })
    const tile = metricQuery(total, Date.now(), { session, errors: defineErrors() })
    const own = queryOptionsOf(total, { me })
    expect(tile.queryKey).toEqual(own.queryKey)
    const queries = client()
    await queries.fetchQuery(tile)
    expect(await queries.fetchQuery({ ...own, staleTime: Infinity })).toMatchObject({ value: 5 })
    expect(queries.getQueryCache().findAll({ queryKey: total.key })).toHaveLength(1)
  })
})

describe("mutationOptionsOf", () => {
  test("runs the action through me.run, with its checks, and rejects with the run's failure", async () => {
    const run = vi.fn(() => Promise.resolve("archived"))
    const order = z.object({ id: z.number(), state: z.string() })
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
    const archive = defineAction(orders, {
      id: "orders.archive",
      can: ({ row }) => row?.state === OrderState.done || { allowed: false, reason: "Only done orders archive." },
      run,
    })
    const me = defineApp({ resources: [orders] }).as(null)
    const observer = new MutationObserver(client(), mutationOptionsOf(archive, { me }))
    expect(await observer.mutate({ on: { id: 1, state: OrderState.done } })).toBe("archived")
    const refused = await observer.mutate({ on: { id: 2, state: OrderState.open } }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(ActionMutationError)
    expect(
      refused instanceof ActionMutationError
        ? [refused.message, refused.reason, refused.cause instanceof ActionRefusedError]
        : [],
    ).toEqual(["Only done orders archive.", ActionFailure.denied, true])
    expect(run).toHaveBeenCalledTimes(1)
  })

  test("a keyed write is sent again with the same key when the failure may be retried; any other once", async () => {
    const keyedRun = flaky()
    const pay = defineAction<void, string>({ id: "orders.pay", idempotency: Idempotency.key, run: keyedRun })
    const plainRun = flaky()
    const note = defineAction<void, string>({ id: "orders.note", run: plainRun })
    const me = defineApp({ actions: [pay, note] }).as(null)
    const queries = new QueryClient()
    const keyed = mutationOptionsOf(pay, { me })
    expect(await new MutationObserver(queries, { ...keyed, retryDelay: 0 }).mutate({})).toBe("paid")
    const keys = keyedRun.mock.calls.map((call) => call[1].idempotencyKey)
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBeTypeOf("string")
    expect(keys[1]).toBe(keys[0])
    const plain = new MutationObserver(queries, { ...mutationOptionsOf(note, { me }), retryDelay: 0 })
    const failed = await plain.mutate({}).catch((error: unknown) => error)
    expect(failed).toBeInstanceOf(ActionMutationError)
    expect(failed instanceof ActionMutationError ? failed.cause : undefined).toMatchObject({ message: "offline" })
    expect(plainRun).toHaveBeenCalledTimes(1)
  })
})
