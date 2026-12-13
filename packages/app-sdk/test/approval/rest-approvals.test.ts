import { describe, expect, test } from "vitest"

import {
  ApprovalDecision,
  ApprovalStatus,
  defineApprovals,
  executeAction,
  HttpMethod,
  isApprovalRefusal,
  isOneOf,
  isRecord,
  pendingRefusal,
  RefusalCause,
  restApprovals,
  restService,
  ServiceErrorKind,
  TargetKind,
  valuesOf,
  type Approvals,
  type Session,
} from "../../src/index.ts"
import { governance, person, seed, type Order } from "./governance-fixtures.ts"

const assistant = { id: "assistant", name: "Assistant" }
const background = { signal: new AbortController().signal }

const decisions = valuesOf(ApprovalDecision)
const statuses = valuesOf(ApprovalStatus)

function contractBackend(approvals: Approvals, session: Session, calls: string[] = []) {
  const send: typeof fetch = async (input, init) => {
    const url = new URL(String(input), "http://app.test")
    calls.push(`${init?.method ?? HttpMethod.get} ${url.pathname}${url.search}`)
    if (init?.method === HttpMethod.post) {
      const body: unknown = JSON.parse(String(init.body))
      if (!isRecord(body) || !isOneOf(decisions, body.decision)) return new Response(null, { status: 400 })
      const id = decodeURIComponent(url.pathname.split("/").at(-1)!)
      return Response.json(
        await approvals.decide(id, body.decision, { session, key: String(body.key), note: String(body.note) }),
      )
    }
    const status = url.searchParams.getAll("status").filter((value) => isOneOf(statuses, value))
    return Response.json({ items: await approvals.list(status.length === 0 ? {} : { status }, background) })
  }
  return send
}

describe("restApprovals", () => {
  test("lists what waits and decides it on the backend, which runs the action once", async () => {
    const { refund, runs } = governance()
    const approvals = defineApprovals({ rules: [{ actions: [refund], when: ({ agent }) => agent }] })
    const agent = person().actAs!(assistant)
    const target = { kind: "row", row: seed[0]! } as const
    await expect(executeAction(refund, target, { reason: "late" }, { session: agent, approvals })).rejects.toThrow(
      "waiting for a person's approval",
    )
    const calls: string[] = []
    const bea = person("Bea Gil")
    const source = restApprovals("/api/approvals/", { fetch: contractBackend(approvals, bea, calls) })
    const [pending] = await source.list({ status: ApprovalStatus.pending }, background)
    expect(pending).toMatchObject({ action: "orders.refund", ids: ["1"], tenant: "north" })
    expect(source.checkDecision(pending!, { session: agent })).toMatchObject({ allowed: false })
    expect(source.checkDecision(pending!, { session: bea })).toBe(true)

    const decided = await source.decide(pending!.id, ApprovalDecision.approve, {
      session: bea,
      key: pending!.key,
      note: "ok",
    })
    expect(decided).toMatchObject({ status: ApprovalStatus.approved, note: "ok" })
    expect(runs).toHaveBeenCalledTimes(1)
    expect(await source.list({ status: [ApprovalStatus.pending] }, background)).toEqual([])
    expect(calls).toEqual([
      "GET /api/approvals?status=pending",
      `POST /api/approvals/${pending!.id}`,
      "GET /api/approvals?status=pending",
    ])
  })

  test("sends the app's headers, and a refused list is an error rather than an empty inbox", async () => {
    const seen: (string | null)[] = []
    const source = restApprovals("/api/approvals", {
      headers: () => ({ "x-app": "shop" }),
      fetch: (_input, init) => {
        seen.push(new Headers(init?.headers).get("x-app"))
        return Promise.resolve(Response.json({ title: "Sign in" }, { status: 401 }))
      },
    })
    await expect(source.list({}, background)).rejects.toMatchObject({
      error: { kind: ServiceErrorKind.forbidden },
    })
    expect(seen).toEqual(["shop"])
  })
})

describe("restService and a write that waits for approval", () => {
  const ticket = {
    id: "ap-1",
    action: "orders.remove",
    status: ApprovalStatus.pending,
    expiresAt: "2026-12-13T10:00:00Z",
  }

  test("throws a 202 carrying the refusal as the approval refusal, with its ticket", async () => {
    const orders = restService<Order, number>("/api/orders", {
      fetch: () => Promise.resolve(Response.json(pendingRefusal(ticket), { status: 202 })),
    })
    const error: unknown = await orders
      .remove({ kind: TargetKind.ids, ids: [2] }, background)
      .catch((failure: unknown) => failure)
    expect(isApprovalRefusal(error)).toBe(true)
    expect(error).toMatchObject({
      action: "orders.remove",
      because: RefusalCause.approvalPending,
      approval: { id: "ap-1", status: ApprovalStatus.pending, expiresAt: "2026-12-13T10:00:00Z" },
    })
  })

  test("takes any other 202 as done", async () => {
    const row = { ...seed[0]!, number: "A-1b" }
    const orders = restService<Order, number>("/api/orders", {
      fetch: () => Promise.resolve(Response.json(row, { status: 202 })),
    })
    await expect(orders.update(1, { number: "A-1b" }, background)).resolves.toEqual(row)
  })
})
