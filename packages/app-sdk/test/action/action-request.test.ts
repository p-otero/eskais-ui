import { z } from "zod"

import { runGoverned } from "../../src/action/governed.ts"
import { describe, expect, expectTypeOf, test } from "vitest"

import {
  ActionFailure,
  ActionScope,
  bodyVersion,
  createSession,
  data,
  defineAction,
  defineBulkAction,
  defineErrors,
  defineResource,
  ErrorReason,
  HttpMethod,
  Idempotency,
  ifMatchVersion,
  memoryService,
  numberField,
  restService,
  ServiceErrorKind,
  TargetKind,
  textField,
  UnreadableAnswerError,
  type ActionTarget,
  type ResourceService,
} from "../../src/index.ts"
import { defineTenant, TenantLocation, TenantTransport } from "../../src/entry/settings.ts"
import { isBulkResult } from "../../src/action/bulk.ts"
import { failedRun } from "../../src/action/failed-run.ts"
import { isString } from "../../src/core/guards.ts"
import { failure } from "../fixtures.ts"

const order = z.object({ id: z.string(), status: z.string(), total: z.number(), version: z.number() })
type Order = z.infer<typeof order>

const row: Order = { id: "a/1", status: "open", total: 20, version: 3 }
const context = { signal: new AbortController().signal, session: createSession({ user: { id: 1 } }) }
const one = (entry: Order): ActionTarget<Order> => ({ kind: TargetKind.row, row: entry })

type Sent = { method: string | undefined; url: string; headers: Headers; body: unknown }

type ServiceOptions = NonNullable<Parameters<typeof restService<Order, string>>[1]>

function setup(
  answer: (sent: Sent) => Response = () => Response.json({ ...row, status: "approved" }),
  options: ServiceOptions = {},
) {
  const sent: Sent[] = []
  const service = restService<Order, string>("/api/orders", {
    ...options,
    fetch: (url, init = {}) => {
      const request = {
        method: init.method,
        url: String(url),
        headers: new Headers(init.headers),
        body: isString(init.body) ? (JSON.parse(init.body) as unknown) : init.body,
      }
      sent.push(request)
      return Promise.resolve(answer(request))
    },
  })
  return {
    sent,
    orders: defineResource("orders", {
      one: "Order",
      other: "Orders",
      service,
      title: (record) => record.status,
      fields: {
        id: data(z.string()),
        status: textField(),
        total: numberField({ required: true }),
        version: numberField({ required: true }),
      },
    }),
  }
}

describe("an action's request", () => {
  test("posts to the record's own endpoint, with no body, and answers the record", async () => {
    const { sent, orders } = setup(undefined, { version: ifMatchVersion() })
    const approve = defineAction(orders, { id: "orders.approve", request: { path: "{id}/approve" } })
    expectTypeOf(approve.rowsOf).returns.toExtend<readonly Order[]>()
    const result = await runGoverned(approve, one(row), undefined, context)
    expect(result).toEqual({ ...row, status: "approved" })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: "POST", url: "/api/orders/a%2F1/approve", body: undefined })
    expect(sent[0]?.headers.has("content-type")).toBe(false)
    expect(approve.scope).toBe(ActionScope.row)
    expect(approve.bulk).toBe(false)
  })

  test("sends the resource's tenant and version", async () => {
    const tenant = defineTenant({
      location: { kind: TenantLocation.path },
      list: () => Promise.resolve([]),
      send: { transport: TenantTransport.header },
    })
    const { sent, orders } = setup(undefined, { version: bodyVersion(), tenant })
    const note = defineAction(orders, {
      id: "orders.note",
      input: {
        note: textField(),
      },
      request: { path: "{id}/notes", method: HttpMethod.put },
    })
    const session = createSession({ user: { id: 1 }, tenant: "acme" })
    await runGoverned(note, one(row), { note: "Call first" }, { ...context, session })
    expect(sent[0]).toMatchObject({ method: "PUT", body: { note: "Call first", version: 3 } })
    expect(sent[0]?.headers.get("x-tenant-id")).toBe("acme")
  })

  test("a name in the path comes from the input, which leaves it out of the body, or from the row", async () => {
    const { sent, orders } = setup()
    const assign = defineAction(orders, {
      id: "orders.assign",
      input: {
        userId: textField(),
        note: textField(),
      },
      request: { path: "{id}/{status}/assignees/{userId}", body: { notify: true } },
    })
    await runGoverned(assign, one(row), { userId: "ana", note: "Yours" }, context)
    expect(sent[0]).toMatchObject({
      url: "/api/orders/a%2F1/open/assignees/ana",
      body: { notify: true, note: "Yours" },
    })
  })

  test("a body function writes the whole body, and a path with a leading slash is whole", async () => {
    const { sent, orders } = setup(() => Response.json({ ok: true }))
    const merge = defineBulkAction(orders, {
      id: "orders.merge",
      input: {
        into: textField(),
      },
      request: {
        path: "/api/merges",
        body: (input, { ids }) => ({ target: input.into, sources: ids }),
      },
    })
    await runGoverned(merge, { kind: TargetKind.rows, rows: [row, { ...row, id: "b" }] }, { into: "c" }, context)
    expect(sent[0]).toMatchObject({ url: "/api/merges", body: { target: "c", sources: ["a/1", "b"] } })
  })

  test("a path that doesn't name the record goes once with every id, for one row too, checked by `returns`", async () => {
    const { sent, orders } = setup(() => Response.json({ assigned: 2 }))
    const assign = defineBulkAction(orders, {
      id: "orders.assignAll",
      input: {
        userId: textField(),
      },
      request: { path: "assign", returns: z.object({ assigned: z.number() }) },
    })
    const rows = [row, { ...row, id: "b" }]
    const result = await runGoverned(assign, { kind: TargetKind.rows, rows }, { userId: "ana" }, context)
    expectTypeOf(result.succeeded).toExtend<readonly Order[]>()
    expect(result).toMatchObject({ succeeded: rows, failed: [] })
    await runGoverned(assign, one(row), { userId: "ana" }, context)
    expect(sent.map((request) => request.body)).toEqual([
      { ids: ["a/1", "b"], userId: "ana" },
      { ids: ["a/1"], userId: "ana" },
    ])
    expect(sent).toHaveLength(2)
  })

  test("an answer that isn't what `returns` says fails, naming the path", async () => {
    const { orders } = setup(() => Response.json({ assigned: "two" }))
    const assign = defineBulkAction(orders, {
      id: "orders.assignAll",
      request: { path: "assign", returns: z.object({ assigned: z.number() }) },
    })
    const failed = await failure(runGoverned(assign, { kind: TargetKind.rows, rows: [row] }, undefined, context))
    expect(failed.message).toContain('"assign"')
    expect(failed.message).toContain("assigned")
  })

  test("an answer `returns` can't read is never sent again: the backend already did the work", async () => {
    const { sent, orders } = setup(() => Response.json({ refunded: "all" }))
    const refund = defineAction(orders, {
      id: "orders.refund",
      idempotency: Idempotency.key,
      request: { path: "{id}/refund", returns: z.object({ refunded: z.number() }) },
    })
    const errors = defineErrors({ reasons: { [ErrorReason.server]: { retry: true } } })
    const failed = await runGoverned(refund, one(row), undefined, { ...context, errors, idempotencyKey: "k1" }).then(
      () => undefined,
      (raw: unknown) => raw,
    )
    expect(failed).toBeInstanceOf(UnreadableAnswerError)
    expect(sent).toHaveLength(1)
    const error = errors.classify(failed)
    expect(error.retryable).toBe(false)
    expect(errors.text(error)).toBe("Done, but its answer wasn't understood (refunded).")
    expect(failedRun(failed, error, errors.text(error))).toMatchObject({ ok: false, reason: ActionFailure.unreadable })
  })

  test("a refusal of the backend keeps its field errors and its words", async () => {
    const { orders } = setup(() =>
      Response.json(
        { title: "Invalid", status: 422, detail: "Not yet.", errors: { reason: ["Say why."] } },
        { status: 422, headers: { "content-type": "application/problem+json" } },
      ),
    )
    const reject = defineAction(orders, {
      id: "orders.reject",
      input: {
        reason: textField(),
      },
      request: { path: "{id}/reject" },
    })
    const failed = await failure(runGoverned(reject, one(row), { reason: "" }, context))
    expect(failed).toMatchObject({ kind: ServiceErrorKind.validation, fields: [{ path: "reason" }] })
  })

  test("a bulk action sends one per row, and its result holds the records as they are now", async () => {
    const { sent, orders } = setup(({ url }) =>
      url.includes("/b/") ? new Response(null, { status: 409 }) : Response.json({ ...row, status: "approved" }),
    )
    const approve = defineBulkAction(orders, { id: "orders.approve", request: { path: "{id}/approve" } })
    const result = await runGoverned(
      approve,
      { kind: TargetKind.rows, rows: [row, { ...row, id: "b" }] },
      undefined,
      context,
    )
    expect(sent.map((request) => request.url)).toEqual(["/api/orders/a%2F1/approve", "/api/orders/b/approve"])
    expect(isBulkResult(result) && result.succeeded).toEqual([{ ...row, status: "approved" }])
    expect(isBulkResult(result) && result.failed.map((entry) => entry.row.id)).toEqual(["b"])
  })

  test("a definition that can't send it fails when it's made", () => {
    expect(() => defineAction({ id: "approve", request: { path: "approve" } })).toThrow(/resource/u)
  })

  test("a bulk endpoint's answer says which rows it didn't change", async () => {
    const other = { ...row, id: "b" }
    const { orders } = setup(() => Response.json({ failed: [{ row: other, error: "Already closed." }] }))
    const close = defineBulkAction(orders, { id: "orders.closeAll", request: { path: "bulk-close" } })
    const result = await runGoverned(close, { kind: TargetKind.rows, rows: [row, other] }, undefined, context)
    expect(result.succeeded).toEqual([row])
    expect(result.failed.map((entry) => entry.row.id)).toEqual(["b"])
  })

  test("a service with no request says so", async () => {
    const { request: _request, ...service }: ResourceService<Order, string> = memoryService<Order, string>(order, {
      rows: [row],
    })
    const orders = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service,
      title: (record) => record.status,
      fields: {
        id: data(z.string()),
        status: textField(),
        total: numberField({ required: true }),
        version: numberField({ required: true }),
      },
    })
    const approve = defineAction(orders, { id: "orders.approve", request: { path: "{id}/approve" } })
    expect((await failure(runGoverned(approve, one(row), undefined, context))).message).toContain("orders")
  })

  test("the in-memory service answers by path: the record with the changes, or a 404", async () => {
    const service = memoryService<Order, string>(order, {
      rows: [row],
      requests: { "{id}/approve": (body) => ({ status: "approved", total: Number(body.total) }) },
    })
    const orders = defineResource("orders", {
      one: "Order",
      other: "Orders",
      service,
      title: (record) => record.status,
      fields: {
        id: data(z.string()),
        status: textField(),
        total: numberField({ required: true }),
        version: numberField({ required: true }),
      },
    })
    const approve = defineAction(orders, {
      id: "orders.approve",
      input: {
        total: numberField({ required: true }),
      },
      request: { path: "{id}/approve" },
    })
    expect(await runGoverned(approve, one(row), { total: 5 }, context)).toMatchObject({ status: "approved", total: 5 })
    expect(service.rows()[0]).toMatchObject({ status: "approved", total: 5 })
    const pay = defineAction(orders, { id: "orders.pay", request: { path: "{id}/pay" } })
    expect(await failure(runGoverned(pay, one(row), undefined, context))).toMatchObject({
      kind: ServiceErrorKind.notFound,
    })
  })
})
