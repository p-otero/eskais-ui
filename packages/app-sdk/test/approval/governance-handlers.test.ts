import { describe, expect, test } from "vitest"

import {
  ApprovalDecision,
  ApprovalRefusedError,
  ApprovalStatus,
  AuditOutcome,
  defineApproval,
  defineAudit,
  defineTenant,
  HttpMethod,
  memoryAuditSink,
  RefusalCause,
  RefusalKind,
  ResourceAction,
  restApprovals,
  restService,
  TargetKind,
  TenantLocation,
  tenantOf,
  type Session,
} from "../../src/index.ts"
import { actionHandler, approvalsHandler } from "../../src/next/server/index.ts"
import { resourceHandler } from "../../src/next/server/handler.ts"
import { governance, person, type Order } from "./governance-fixtures.ts"

const assistant = { id: "assistant", name: "Assistant" }
const background = { signal: new AbortController().signal }

function post(path: string, body: unknown) {
  return new Request(`http://app.test${path}`, { method: HttpMethod.post, body: JSON.stringify(body) })
}

function wire() {
  const fixtures = governance()
  const sink = memoryAuditSink()
  const audit = defineAudit({ sink, resources: [fixtures.orders] })
  const approvals = defineApproval({
    audit,
    rules: [
      { actions: [fixtures.refund], when: ({ agent }) => agent },
      { resource: fixtures.orders, operations: [ResourceAction.remove], when: ({ agent }) => agent },
    ],
  })
  let current: Session | undefined = person()
  const as = (session: Session | undefined) => {
    current = session
  }
  const actions = actionHandler({
    actions: [fixtures.refund, fixtures.archive],
    session: () => current,
    tenant: defineTenant({
      location: { kind: TenantLocation.path },
      list: ({ session }) => Promise.resolve([{ id: String(tenantOf(session)), name: String(tenantOf(session)) }]),
      member: (id, { session }) => tenantOf(session) === id,
      field: "tenant",
    }),
    approvals,
    audit,
  })
  const call = (action: string, body: unknown) =>
    actions.POST(post(`/api/north/actions/${action}`, body), { params: Promise.resolve({ action, tenant: "north" }) })
  const inbox = approvalsHandler(approvals, { session: () => current })
  return { ...fixtures, sink, audit, approvals, as, call, inbox }
}

describe("actionHandler", () => {
  test("previews, runs, answers 202 for a call waiting for approval and a 403 problem for a refused one", async () => {
    const { call, as, runs, sink } = wire()
    const preview = await call("orders.refund", { target: { id: "1" }, input: { reason: "late" }, preview: true })
    expect(await preview.json()).toMatchObject({ preview: { summary: "Refunds A-1: late" } })
    expect(runs).not.toHaveBeenCalled()

    const done = await call("orders.refund", { target: { id: "1" }, input: { reason: "late" } })
    expect(done.status).toBe(200)
    expect(await done.json()).toMatchObject({ result: { id: 1, state: "refunded" } })

    as(person().actAs!(assistant))
    const waiting = await call("orders.refund", { target: { id: "2" }, input: { reason: "late" } })
    expect(waiting.status).toBe(202)
    expect(await waiting.json()).toMatchObject({
      code: RefusalKind.unavailable,
      because: RefusalCause.approvalPending,
      approval: { status: ApprovalStatus.pending },
    })

    as(person().actAs!(assistant, { permissions: [] }))
    const refused = await call("orders.archive", { target: { id: "1" } })
    expect(refused.status).toBe(403)
    expect(await refused.json()).toMatchObject({
      refusal: { action: "orders.archive", reason: "Assistant wasn't granted orders.archive for you" },
    })
    expect(sink.entries().map((entry) => entry.outcome)).toEqual([
      AuditOutcome.refused,
      AuditOutcome.awaitingApproval,
      AuditOutcome.done,
    ])
  })

  test("a row of another tenant or an unknown action answers 404", async () => {
    const { call } = wire()
    expect((await call("orders.refund", { target: { id: "3" }, input: { reason: "x" } })).status).toBe(404)
    expect((await call("orders.unknown", {})).status).toBe(404)
  })
})

describe("approvalsHandler", () => {
  test("lists the tenant's pending approvals and lets a person decide one, through restApprovals", async () => {
    const { call, as, inbox, runs } = wire()
    as(person().actAs!(assistant))
    await call("orders.refund", { target: { id: "1" }, input: { reason: "late" } })
    const source = restApprovals({
      url: "/api/approvals",
      fetch: (input, init) => {
        const url = new URL(String(input), "http://app.test")
        const id = url.pathname.split("/").slice(3)
        const request = new Request(url, init)
        const context = { params: Promise.resolve(id.length === 0 ? {} : { id }) }
        return init?.method === HttpMethod.post ? inbox.POST(request, context) : inbox.GET(request, context)
      },
    })
    const [pending] = await source.list({ status: [ApprovalStatus.pending] }, background)
    expect(pending).toMatchObject({ action: "orders.refund", ids: ["1"], tenant: "north" })

    await expect(source.decide(pending!.id, ApprovalDecision.approve, { session: person() })).rejects.toThrow(
      "approve isn't available: only a person can decide an approval. [unavailable:approve]",
    )
    as(person("Bea Gil"))
    const decided = await source.decide(pending!.id, ApprovalDecision.approve, { session: person("Bea Gil") })
    expect(decided.status).toBe(ApprovalStatus.approved)
    expect(runs).toHaveBeenCalledTimes(1)
    expect(await source.list({ status: [ApprovalStatus.pending] }, background)).toEqual([])

    as(person("Cris Paz", [], "south"))
    const elsewhere = await inbox.POST(post(`/api/approvals/${pending!.id}`, { decision: ApprovalDecision.reject }), {
      params: Promise.resolve({ id: [pending!.id] }),
    })
    expect(elsewhere.status).toBe(404)
    as(undefined)
    expect(
      (await inbox.GET(new Request("http://app.test/api/approvals"), { params: Promise.resolve({}) })).status,
    ).toBe(401)
  })
})

describe("resourceHandler with approvals and audit", () => {
  test("an agent's remove answers 202, which restService throws as an approval refusal; writes are audited", async () => {
    const fixtures = governance()
    const sink = memoryAuditSink()
    const audit = defineAudit({ sink, resources: [fixtures.orders] })
    const approvals = defineApproval({
      rules: [{ resource: fixtures.orders, operations: [ResourceAction.remove], when: ({ agent }) => agent }],
    })
    let current = person().actAs!(assistant)
    const handler = resourceHandler(fixtures.orders, { session: () => current, approvals, audit })
    const client = restService<Order, number>("/api/orders", {
      fetch: (input, init) => {
        const url = new URL(String(input), "http://app.test")
        const id = url.pathname.split("/").slice(3)
        const method = init?.method ?? HttpMethod.get
        const route =
          method === HttpMethod.delete ? handler.DELETE : method === HttpMethod.patch ? handler.PATCH : handler.GET
        return route(new Request(url, init), { params: Promise.resolve(id.length === 0 ? {} : { id }) })
      },
    })
    const error = await client.remove({ kind: TargetKind.ids, ids: [2] }, background).then(
      () => undefined,
      (failure: unknown) => failure,
    )
    expect(error).toBeInstanceOf(ApprovalRefusedError)
    expect(error).toHaveProperty("because", RefusalCause.approvalPending)
    expect(await fixtures.service.get(2, background)).toMatchObject({ id: 2 })

    current = person()
    await client.update(1, { number: "A-1b", pin: "0000" }, background)
    expect(sink.entries().map((entry) => [entry.operation, entry.outcome])).toEqual([
      [ResourceAction.update, AuditOutcome.done],
      [ResourceAction.remove, AuditOutcome.awaitingApproval],
    ])
    expect(sink.entries()[0]?.input).toEqual({ number: "A-1b", pin: "[redacted]" })
    expect(sink.entries()[1]?.actors.map((actor) => actor.kind)).toEqual(["agent", "person"])
  })
})
