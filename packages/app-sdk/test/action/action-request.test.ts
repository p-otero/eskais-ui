import { describe, expect, expectTypeOf, test } from "vitest"
import { z } from "zod"

import {
  ActionScope,
  ActionTargetKind,
  bodyVersion,
  createSession,
  defineAction,
  defineBulkAction,
  defineResource,
  defineTenant,
  HttpMethod,
  ifMatchVersion,
  isBulkResult,
  memoryService,
  restService,
  ServiceErrorKind,
  TenantLocation,
  TenantTransport,
  type ActionTarget,
  type ResourceService,
} from "../../src/index.ts"
import { isString } from "../../src/core/guards.ts"
import { failure } from "../fixtures.ts"

const order = z.object({ id: z.string(), status: z.string(), total: z.number(), version: z.number() })
type Order = z.infer<typeof order>

const row: Order = { id: "a/1", status: "open", total: 20, version: 3 }
const context = { signal: new AbortController().signal, session: createSession({ user: { id: 1 }, can: () => true }) }
const one = (entry: Order): ActionTarget<Order> => ({ kind: ActionTargetKind.row, row: entry })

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
  return { sent, orders: defineResource<Order>()({ key: "orders", schema: order, service }) }
}

describe("an action's request", () => {
  test("posts to the record's own endpoint, with no body, and answers the record", async () => {
    const { sent, orders } = setup(undefined, { version: ifMatchVersion() })
    const approve = defineAction({ id: "orders.approve", resource: orders, request: { path: "{id}/approve" } })
    expectTypeOf(approve.rowsOf).returns.toExtend<readonly Order[]>()
    const result = await approve.execute(one(row), undefined, context)
    expect(result).toEqual({ ...row, status: "approved" })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ method: "POST", url: "/api/orders/a%2F1/approve", body: undefined })
    expect(sent[0]?.headers.has("content-type")).toBe(false)
    expect(approve.scopes).toEqual([ActionScope.row])
  })

  test("sends the resource's tenant and version", async () => {
    const tenant = defineTenant({
      location: { kind: TenantLocation.path },
      list: () => Promise.resolve([]),
      send: { transport: TenantTransport.header },
    })
    const { sent, orders } = setup(undefined, { version: bodyVersion(), tenant })
    const note = defineAction({
      id: "orders.note",
      resource: orders,
      input: z.object({ note: z.string() }),
      request: { path: "{id}/notes", method: HttpMethod.put },
    })
    const session = createSession({ user: { id: 1 }, tenant: "acme", can: () => true })
    await note.execute(one(row), { note: "Call first" }, { ...context, session })
    expect(sent[0]).toMatchObject({ method: "PUT", body: { note: "Call first", version: 3 } })
    expect(sent[0]?.headers.get("x-tenant-id")).toBe("acme")
  })

  test("a name in the path comes from the input, which leaves it out of the body, or from the row", async () => {
    const { sent, orders } = setup()
    const assign = defineAction({
      id: "orders.assign",
      resource: orders,
      input: z.object({ userId: z.string(), note: z.string() }),
      request: { path: "{id}/{status}/assignees/{userId}", body: { notify: true } },
    })
    await assign.execute(one(row), { userId: "ana", note: "Yours" }, context)
    expect(sent[0]).toMatchObject({
      url: "/api/orders/a%2F1/open/assignees/ana",
      body: { notify: true, note: "Yours" },
    })
  })

  test("a body function writes the whole body, and a path with a leading slash is whole", async () => {
    const { sent, orders } = setup(() => Response.json({ ok: true }))
    const merge = defineAction({
      id: "orders.merge",
      resource: orders,
      scope: ActionScope.bulk,
      input: z.object({ into: z.string() }),
      request: {
        path: "/api/merges",
        body: (input, { ids }) => ({ target: input.into, sources: ids }),
      },
    })
    await merge.execute({ kind: ActionTargetKind.rows, rows: [row, { ...row, id: "b" }] }, { into: "c" }, context)
    expect(sent[0]).toMatchObject({ url: "/api/merges", body: { target: "c", sources: ["a/1", "b"] } })
  })

  test("one call for several rows sends their ids, for one row too, and `returns` is what it answers", async () => {
    const { sent, orders } = setup(() => Response.json({ assigned: 2 }))
    const assign = defineAction({
      id: "orders.assignAll",
      resource: orders,
      scope: [ActionScope.row, ActionScope.bulk],
      input: z.object({ userId: z.string() }),
      request: { path: "assign", returns: z.object({ assigned: z.number() }) },
    })
    const rows = [row, { ...row, id: "b" }]
    const result = await assign.execute({ kind: ActionTargetKind.rows, rows }, { userId: "ana" }, context)
    expectTypeOf(result).toEqualTypeOf<{ assigned: number }>()
    expect(result.assigned).toBe(2)
    await assign.execute(one(row), { userId: "ana" }, context)
    expect(sent.map((request) => request.body)).toEqual([
      { ids: ["a/1", "b"], userId: "ana" },
      { ids: ["a/1"], userId: "ana" },
    ])
    const all = { kind: ActionTargetKind.query, filter: {}, except: [] } as const
    expect(await failure(assign.execute(all, { userId: "ana" }, context))).toMatchObject({
      kind: ServiceErrorKind.validation,
    })
    expect(sent).toHaveLength(2)
  })

  test("an answer that isn't what `returns` says fails, naming the path", async () => {
    const { orders } = setup(() => Response.json({ assigned: "two" }))
    const assign = defineAction({
      id: "orders.assignAll",
      resource: orders,
      scope: ActionScope.bulk,
      request: { path: "assign", returns: z.object({ assigned: z.number() }) },
    })
    const failed = await failure(assign.execute({ kind: ActionTargetKind.rows, rows: [row] }, undefined, context))
    expect(failed.message).toContain('"assign"')
    expect(failed.message).toContain("assigned")
  })

  test("a refusal of the backend keeps its field errors and its words", async () => {
    const { orders } = setup(() =>
      Response.json(
        { title: "Invalid", status: 422, detail: "Not yet.", errors: { reason: ["Say why."] } },
        { status: 422, headers: { "content-type": "application/problem+json" } },
      ),
    )
    const reject = defineAction({
      id: "orders.reject",
      resource: orders,
      input: z.object({ reason: z.string() }),
      request: { path: "{id}/reject" },
    })
    const failed = await failure(reject.execute(one(row), { reason: "" }, context))
    expect(failed).toMatchObject({ kind: ServiceErrorKind.validation, fields: [{ path: "reason" }] })
  })

  test("a bulk action sends one per row, and its result holds the records as they are now", async () => {
    const { sent, orders } = setup(({ url }) =>
      url.includes("/b/") ? new Response(null, { status: 409 }) : Response.json({ ...row, status: "approved" }),
    )
    const approve = defineBulkAction({ id: "orders.approve", resource: orders, request: { path: "{id}/approve" } })
    const result = await approve.execute(
      { kind: ActionTargetKind.rows, rows: [row, { ...row, id: "b" }] },
      undefined,
      context,
    )
    expect(sent.map((request) => request.url)).toEqual(["/api/orders/a%2F1/approve", "/api/orders/b/approve"])
    expect(isBulkResult(result) && result.succeeded).toEqual([{ ...row, status: "approved" }])
    expect(isBulkResult(result) && result.failed.map((entry) => entry.row.id)).toEqual(["b"])
  })

  test("a definition that can't send it fails when it's made", () => {
    const { orders } = setup()
    expect(() => defineAction({ id: "approve", request: { path: "approve" } })).toThrow(/resource/u)
    expect(() =>
      defineAction({
        id: "orders.approve",
        resource: orders,
        scope: [ActionScope.row, ActionScope.bulk],
        request: { path: "{id}/approve" },
      }),
    ).toThrow(/defineBulkAction/u)
  })

  test("a service with no request says so", async () => {
    const { request: _request, ...service }: ResourceService<Order, string> = memoryService<Order, string>(order, {
      rows: [row],
    })
    const orders = defineResource<Order>()({ key: "orders", schema: order, service })
    const approve = defineAction({ id: "orders.approve", resource: orders, request: { path: "{id}/approve" } })
    expect((await failure(approve.execute(one(row), undefined, context))).message).toContain("orders")
  })

  test("the in-memory service answers by path: the record with the changes, or a 404", async () => {
    const service = memoryService<Order, string>(order, {
      rows: [row],
      requests: { "{id}/approve": (body) => ({ status: "approved", total: Number(body.total) }) },
    })
    const orders = defineResource<Order>()({ key: "orders", schema: order, service })
    const approve = defineAction({
      id: "orders.approve",
      resource: orders,
      input: z.object({ total: z.number() }),
      request: { path: "{id}/approve" },
    })
    expect(await approve.execute(one(row), { total: 5 }, context)).toMatchObject({ status: "approved", total: 5 })
    expect(service.rows()[0]).toMatchObject({ status: "approved", total: 5 })
    const pay = defineAction({ id: "orders.pay", resource: orders, request: { path: "{id}/pay" } })
    expect(await failure(pay.execute(one(row), undefined, context))).toMatchObject({ kind: ServiceErrorKind.notFound })
  })
})
