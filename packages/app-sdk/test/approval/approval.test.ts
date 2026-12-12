import { describe, expect, test } from "vitest"

import {
  ActionTargetKind,
  ApprovalDecision,
  ApprovalRefusedError,
  ApprovalStatus,
  AuditOutcome,
  defineApproval,
  defineAudit,
  executeAction,
  isApprovalRefusal,
  isRecord,
  memoryApprovalStore,
  memoryAuditSink,
  RefusalCause,
  RefusalKind,
  requesterName,
  ResourceAction,
  type Approval,
  type ApprovalRequest,
} from "../../src/index.ts"
import { governance, OrderState, person, seed } from "./governance-fixtures.ts"

const assistant = { id: "assistant", name: "Assistant" }
const row = (index: number) => ({ kind: ActionTargetKind.row, row: seed[index]! }) as const
const background = { signal: new AbortController().signal }

function caught(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  )
}

describe("action preview", () => {
  test("says what it would change without changing it, checked like execute", async () => {
    const { refund, service, runs } = governance()
    const preview = await refund.preview(row(0), { reason: "late" }, { session: person() })
    expect(preview).toEqual({
      summary: "Refunds A-1: late",
      records: [
        {
          id: "1",
          title: "Order A-1",
          kind: "updated",
          changes: [{ path: "state", before: "open", after: "refunded" }],
        },
      ],
    })
    expect(runs).not.toHaveBeenCalled()
    expect((await service.get(1, background)).state).toBe(OrderState.open)
    expect(refund.previews).toBe(true)
    await expect(
      refund.preview(row(0), { reason: "late" }, { session: person("Ana Ruiz", ["orders.refund"]) }),
    ).rejects.toThrow("orders.refund isn't available: Ana Ruiz can't orders.refund. [unavailable:orders.refund]")
  })

  test("an action without a preview refuses to give one, with why", async () => {
    const { archive } = governance()
    expect(archive.previews).toBe(false)
    await expect(archive.preview(row(0), undefined)).rejects.toThrow(
      "orders.archive isn't available: it has no preview. [unavailable:orders.archive]",
    )
  })
})

function setup(rule: Partial<Parameters<typeof defineApproval>[0]["rules"][number]> = {}, now = () => 1_000) {
  const fixtures = governance()
  const store = memoryApprovalStore()
  const sink = memoryAuditSink()
  const audit = defineAudit({ sink, resources: [fixtures.orders], now })
  const approvals = defineApproval({
    store,
    audit,
    now,
    expiresIn: 60_000,
    rules: [
      {
        actions: [fixtures.refund],
        when: ({ agent, rows }: ApprovalRequest) =>
          agent || rows.some((one) => isRecord(one) && Number(one.total) > 500),
        reason: "Refunds by an agent or over 500 need a person",
        ...rule,
      },
    ],
  })
  return { ...fixtures, store, sink, audit, approvals }
}

describe("defineApproval", () => {
  test("an agent's call waits for a person: a structured refusal with code, the approval stored with its preview", async () => {
    const { approvals, refund, runs, store } = setup()
    const agent = person().actAs!(assistant)
    const error = await caught(approvals.execute(refund, row(0), { reason: "late" }, { session: agent }))
    expect(error).toBeInstanceOf(ApprovalRefusedError)
    if (!isApprovalRefusal(error)) throw new Error("expected an approval refusal")
    expect(error.message).toBe(
      "orders.refund isn't available: it's waiting for a person's approval. [unavailable:orders.refund]",
    )
    expect(error.because).toBe(RefusalCause.approvalPending)
    expect(error.kind).toBe(RefusalKind.unavailable)
    expect(error.toJSON()).toMatchObject({
      action: "orders.refund",
      code: RefusalKind.unavailable,
      because: RefusalCause.approvalPending,
      approval: { status: ApprovalStatus.pending, expiresAt: 61_000 },
    })
    expect(runs).not.toHaveBeenCalled()
    const [stored] = await store.list({}, background)
    expect(stored).toMatchObject({
      action: "orders.refund",
      label: "Refund",
      ids: ["1"],
      reason: "Refunds by an agent or over 500 need a person",
      status: ApprovalStatus.pending,
      tenant: "north",
      preview: { summary: "Refunds A-1: late" },
    })
    expect(requesterName(stored!.requestedBy)).toBe("Assistant for Ana Ruiz")

    const again = await caught(approvals.execute(refund, row(0), { reason: "late" }, { session: agent }))
    expect(isApprovalRefusal(again) && again.approval.id).toBe(stored!.id)
    expect(await store.list({}, background)).toHaveLength(1)
  })

  test("a call no rule covers runs at once: a person's small refund", async () => {
    const { approvals, refund, runs } = setup()
    const result = await approvals.execute(refund, row(0), { reason: "late" }, { session: person() })
    expect(result.state).toBe(OrderState.refunded)
    expect(runs).toHaveBeenCalledWith(1, "late")
    await expect(approvals.execute(refund, row(1), { reason: "big" }, { session: person() })).rejects.toThrow(
      "waiting for a person's approval",
    )
  })

  test("approving runs the call once, even approved twice at once; the requester's next call gets its result", async () => {
    const { approvals, refund, runs, store } = setup()
    const agent = person().actAs!(assistant)
    await caught(approvals.execute(refund, row(0), { reason: "late" }, { session: agent }))
    const [pending] = await store.list({}, background)
    const boss = person("Bea Gil")
    const [first, second] = await Promise.all([
      approvals.decide(pending!.id, ApprovalDecision.approve, { session: boss }),
      approvals.decide(pending!.id, ApprovalDecision.approve, { session: boss }),
    ])
    expect(runs).toHaveBeenCalledTimes(1)
    expect(first.status).toBe(ApprovalStatus.approved)
    expect(second.status).toBe(ApprovalStatus.approved)
    const decided = await store.get(pending!.id, background)
    expect(decided?.outcome).toMatchObject({ ok: true, result: { id: 1, state: OrderState.refunded } })
    expect(decided?.decidedBy?.map((actor) => actor.id)).toEqual(["bea-gil"])
    expect((await approvals.decide(pending!.id, ApprovalDecision.approve, { session: boss })).id).toBe(pending!.id)
    expect(runs).toHaveBeenCalledTimes(1)

    const result = await approvals.execute(refund, row(0), { reason: "late" }, { session: agent })
    expect(result).toMatchObject({ id: 1, state: OrderState.refunded })
    expect(runs).toHaveBeenCalledTimes(1)
    await expect(approvals.execute(refund, row(0), { reason: "late" }, { session: agent })).rejects.toThrow(
      "waiting for a person's approval",
    )
    expect(await store.list({ status: ApprovalStatus.pending }, background)).toHaveLength(1)
  })

  test("a rejection reaches the requester as a refusal with the person's note; agents never decide", async () => {
    const { approvals, refund, store, runs } = setup()
    const agent = person().actAs!(assistant)
    await caught(approvals.execute(refund, row(0), { reason: "late" }, { session: agent }))
    const [pending] = await store.list({}, background)
    await expect(approvals.decide(pending!.id, ApprovalDecision.approve, { session: agent })).rejects.toThrow(
      "approve isn't available: only a person can decide an approval. [unavailable:approve]",
    )
    expect(approvals.checkDecision(pending!, { session: agent })).toEqual({
      allowed: false,
      reason: "only a person can decide an approval",
    })
    await approvals.decide(pending!.id, ApprovalDecision.reject, { session: person("Bea Gil"), note: "not this one" })
    const error = await caught(approvals.execute(refund, row(0), { reason: "late" }, { session: agent }))
    expect(isApprovalRefusal(error) && error.because).toBe(RefusalCause.approvalRejected)
    expect(error).toHaveProperty(
      "message",
      "orders.refund was refused: a person rejected it: not this one. [refused:orders.refund]",
    )
    expect(runs).not.toHaveBeenCalled()
    await expect(
      approvals.decide(pending!.id, ApprovalDecision.approve, { session: person("Bea Gil") }),
    ).rejects.toThrow("it was already rejected")
  })

  test("who may approve is the rule's `approvers`; a pending approval expires", async () => {
    let clock = 1_000
    const { approvals, refund, store } = setup(
      {
        approvers: (session) =>
          (isRecord(session?.user) && session.user.id === "bea-gil") || {
            allowed: false,
            reason: "only Bea approves refunds",
          },
      },
      () => clock,
    )
    const agent = person().actAs!(assistant)
    await caught(approvals.execute(refund, row(0), { reason: "late" }, { session: agent }))
    const [pending] = await store.list({}, background)
    expect(approvals.checkDecision(pending!, { session: person("Ana Ruiz") })).toEqual({
      allowed: false,
      reason: "only Bea approves refunds",
    })
    expect(approvals.checkDecision(pending!, { session: person("Bea Gil") })).toBe(true)
    clock = 70_000
    const listed = await approvals.list({}, background)
    expect(listed.map((one: Approval) => one.status)).toEqual([ApprovalStatus.expired])
    await expect(
      approvals.decide(pending!.id, ApprovalDecision.approve, { session: person("Bea Gil") }),
    ).rejects.toThrow("it was already expired")
    await expect(approvals.execute(refund, row(0), { reason: "late" }, { session: agent })).rejects.toThrow(
      "waiting for a person's approval",
    )
    expect(await approvals.list({ status: ApprovalStatus.pending }, background)).toHaveLength(1)
  })

  test("a resource's own writes can need approval, and run once approved", async () => {
    const fixtures = governance()
    const approvals = defineApproval({
      rules: [{ resource: fixtures.orders, operations: [ResourceAction.remove], when: ({ agent }) => agent }],
    })
    const agent = person().actAs!(assistant)
    const remove = () => fixtures.service.remove({ kind: "ids", ids: [2] }, background)
    await expect(
      approvals.executeWrite(
        fixtures.orders,
        ResourceAction.remove,
        { ids: ["2"], rows: [seed[1]] },
        { session: agent },
        remove,
      ),
    ).rejects.toThrow("orders.remove isn't available: it's waiting for a person's approval.")
    const [pending] = await approvals.list({}, background)
    expect(pending?.label).toBe("orders.remove · Order A-2")
    await approvals.decide(pending!.id, ApprovalDecision.approve, { session: person("Bea Gil") })
    await expect(fixtures.service.get(2, background)).rejects.toThrow("There is no record 2.")
  })

  test("executeAction records each call in the audit log, with the agent's chain and its tenant", async () => {
    const { approvals, refund, audit, sink, store } = setup()
    const agent = person().actAs!(assistant)
    await caught(executeAction(refund, row(0), { reason: "late" }, { session: agent, approvals, audit }))
    await executeAction(refund, row(0), { reason: "late" }, { session: person(), approvals, audit })
    await caught(
      executeAction(
        refund,
        row(2),
        { reason: "x" },
        { session: person("Ana Ruiz", ["orders.refund"]), approvals, audit },
      ),
    )
    const [pending] = await store.list({}, background)
    await approvals.decide(pending!.id, ApprovalDecision.approve, { session: person("Bea Gil") })
    const entries = sink.entries()
    expect(entries.map((entry) => entry.outcome)).toEqual([
      AuditOutcome.approved,
      AuditOutcome.refused,
      AuditOutcome.done,
      AuditOutcome.awaitingApproval,
    ])
    expect(entries[3]).toMatchObject({
      actors: [
        { kind: "agent", id: "assistant", name: "Assistant" },
        { kind: "person", id: "ana-ruiz", name: "Ana Ruiz" },
      ],
      tenant: "north",
      resource: "orders",
      operation: "orders.refund",
      ids: ["1"],
      input: { reason: "late" },
      approval: pending!.id,
    })
    expect(entries[1]?.detail).toBe("Ana Ruiz can't orders.refund")
    expect(entries[0]?.actors.map((actor) => actor.id)).toEqual(["bea-gil"])
  })
})
