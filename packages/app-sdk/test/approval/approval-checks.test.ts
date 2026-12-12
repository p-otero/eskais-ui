import { describe, expect, test } from "vitest"

import {
  actAs,
  ActionTargetKind,
  AgentAccess,
  ApprovalDecision,
  ApprovalStatus,
  AuditOutcome,
  defineApprovals,
  defineAudit,
  isApprovalRefusal,
  memoryApprovalStore,
  memoryAuditSink,
  RefusalCause,
  type Approval,
  type ApprovalRule,
  type ApprovalsOptions,
  type Session,
} from "../../src/index.ts"
import { governance, OrderState, person, seed } from "./governance-fixtures.ts"

const background = { signal: new AbortController().signal }
const assistant = { id: "assistant", name: "Assistant" }
const target = { kind: ActionTargetKind.row, row: seed[0]! } as const
const input = { reason: "late" }
const bea = person("Bea Gil")

function setup(options: Partial<ApprovalsOptions> = {}, rule: Partial<ApprovalRule> = {}) {
  const fixtures = governance()
  const store = options.store ?? memoryApprovalStore()
  const sink = memoryAuditSink()
  const approvals = defineApprovals({
    audit: defineAudit({ sink }),
    ...options,
    store,
    rules: [{ actions: [fixtures.refund], ...rule }],
  })
  async function ask(session: Session | undefined): Promise<Approval> {
    await approvals.execute(fixtures.refund, target, input, { session }).catch(() => undefined)
    const [newest] = await store.list({}, background)
    return newest!
  }
  return { ...fixtures, store, sink, approvals, ask }
}

/** A person whose permissions change while their session stays. */
function revocable() {
  const denied = new Set<string>()
  const base = person()
  const session: Session = {
    ...base,
    can: (use) => (denied.has(use) ? { allowed: false, reason: `Ana Ruiz can't ${use}` } : true),
  }
  return { session, deny: (use: string) => denied.add(use) }
}

describe("what approving checks again", () => {
  test("a requester who lost the permission meanwhile: the call doesn't run, and the approval is spent", async () => {
    const ana = revocable()
    const { approvals, ask, runs, store, sink } = setup()
    const pending = await ask(actAs(ana.session, assistant))
    ana.deny("orders.refund")
    await expect(approvals.decide(pending.id, ApprovalDecision.approve, { session: bea })).rejects.toThrow(
      "approve isn't available: whoever asked can't do it any more: Ana Ruiz can't orders.refund. [unavailable:approve]",
    )
    expect(runs).not.toHaveBeenCalled()
    expect((await store.get(pending.id, background))?.status).toBe(ApprovalStatus.expired)
    expect(sink.entries()[0]).toMatchObject({ outcome: AuditOutcome.refused, approval: pending.id })
  })

  test("an agent whose grant was narrowed: the session it has now counts, and another's is ignored", async () => {
    const { approvals, ask, runs } = setup()
    const ana = person()
    const narrowed = actAs(ana, assistant, { permissions: AgentAccess.readOnly })
    const pending = await ask(actAs(ana, assistant))
    await expect(
      approvals.decide(pending.id, ApprovalDecision.approve, { session: ana, requester: narrowed }),
    ).rejects.toThrow("Assistant acts for you read-only")
    expect(runs).not.toHaveBeenCalled()

    const again = await ask(actAs(ana, assistant))
    await approvals.decide(again.id, ApprovalDecision.approve, { session: ana, requester: person("Ivo Paz") })
    expect(runs).toHaveBeenCalledTimes(1)
  })

  test("`requesterSession` finds whoever asked after a reload; without it the call doesn't run", async () => {
    const store = memoryApprovalStore()
    const first = setup({ store })
    const pending = await first.ask(actAs(person(), assistant))

    const reloaded = setup({ store })
    await expect(reloaded.approvals.decide(pending.id, ApprovalDecision.approve, { session: bea })).rejects.toThrow(
      "the permissions of whoever asked can't be checked here",
    )
    const asked = await reloaded.ask(actAs(person(), assistant))
    const resolving = setup({
      store,
      requesterSession: (approval) =>
        approval.requestedBy.at(-1)?.id === "ana-ruiz" ? actAs(person(), assistant) : undefined,
    })
    await resolving.approvals.decide(asked.id, ApprovalDecision.approve, { session: bea })
    expect(resolving.runs).toHaveBeenCalledTimes(1)
    expect(reloaded.runs).not.toHaveBeenCalled()
  })

  test("a record that changed or went away since it was asked", async () => {
    const { approvals, ask, runs, service, refund } = setup()
    const agent = actAs(person(), assistant)
    const changed = await ask(agent)
    await service.update(1, { total: 4_000 }, background)
    await expect(approvals.decide(changed.id, ApprovalDecision.approve, { session: bea })).rejects.toThrow(
      "the record changed since it was asked; it has to be asked again",
    )
    const asked = await approvals.execute(refund, target, input, { session: agent }).catch((error: unknown) => error)
    expect(isApprovalRefusal(asked) && asked.approval.id).not.toBe(changed.id)
    const gone = await ask(agent)
    await service.remove({ kind: "ids", ids: [1] }, background)
    await expect(approvals.decide(gone.id, ApprovalDecision.approve, { session: bea })).rejects.toThrow(
      "the record changed since it was asked",
    )
    expect(runs).not.toHaveBeenCalled()
  })

  test("the input the person read: a stored call that was altered is refused", async () => {
    const { approvals, ask, runs, store } = setup()
    const pending = await ask(actAs(person(), assistant))
    await store.transition(
      pending.id,
      ApprovalStatus.pending,
      { ...pending, input: { reason: "something else" } },
      background,
    )
    await expect(approvals.decide(pending.id, ApprovalDecision.approve, { session: bea })).rejects.toThrow(
      "it isn't the request you read any more",
    )
    await store.transition(pending.id, ApprovalStatus.pending, pending, background)
    await expect(
      approvals.decide(pending.id, ApprovalDecision.approve, { session: bea, key: "another" }),
    ).rejects.toThrow("it isn't the request you read any more")
    await approvals.decide(pending.id, ApprovalDecision.approve, { session: bea, key: pending.key })
    expect(runs).toHaveBeenCalledExactlyOnceWith(1, "late")
  })
})

describe("who may decide", () => {
  test("another tenant's approval isn't there: neither listed nor decided", async () => {
    const { approvals, ask, runs } = setup()
    const pending = await ask(actAs(person(), assistant))
    const south = person("Sol Rey", [], "south")
    expect(await approvals.list({}, { ...background, session: south })).toEqual([])
    expect(await approvals.list({}, { ...background, session: bea })).toHaveLength(1)
    const missing = { allowed: false, reason: `there's no approval ${pending.id}` }
    expect(approvals.checkDecision(pending, { session: south })).toEqual(missing)
    await expect(approvals.decide(pending.id, ApprovalDecision.reject, { session: south })).rejects.toThrow(
      missing.reason,
    )
    expect(runs).not.toHaveBeenCalled()
  })

  test("a person's own call takes someone else, unless the rule says otherwise; an agent's is their own to decide", async () => {
    const ana = person()
    const strict = setup()
    const own = await strict.ask(ana)
    expect(strict.approvals.checkDecision(own, { session: ana })).toEqual({
      allowed: false,
      reason: "you asked for it, so someone else decides",
    })
    await expect(strict.approvals.decide(own.id, ApprovalDecision.approve, { session: ana })).rejects.toThrow(
      "someone else decides",
    )
    const asked = await setup().ask(actAs(ana, assistant))
    expect(strict.approvals.checkDecision(asked, { session: ana })).toBe(true)

    const lenient = setup({}, { selfApproval: true })
    const allowed = await lenient.ask(ana)
    await lenient.approvals.decide(allowed.id, ApprovalDecision.approve, { session: ana })
    expect(lenient.runs).toHaveBeenCalledTimes(1)
  })
})

test("a requester who asks again while the approved call still runs waits: it never runs twice", async () => {
  const { approvals, ask, refund, service, runs } = setup()
  const agent = actAs(person(), assistant)
  const pending = await ask(agent)
  let finish: () => void = () => undefined
  const update = service.update
  service.update = async (...given) => {
    await new Promise<void>((resolve) => {
      finish = resolve
    })
    return update.call(service, ...given)
  }
  const deciding = approvals.decide(pending.id, ApprovalDecision.approve, { session: bea })
  await expect.poll(() => runs.mock.calls.length).toBe(1)
  const again = await approvals.execute(refund, target, input, { session: agent }).catch((error: unknown) => error)
  expect(isApprovalRefusal(again) && again.toJSON()).toMatchObject({
    because: RefusalCause.approvalPending,
    reason: "a person approved it and it's still running",
    approval: { id: pending.id, status: ApprovalStatus.approved },
  })
  finish()
  await deciding
  expect(await approvals.execute(refund, target, input, { session: agent })).toMatchObject({
    state: OrderState.refunded,
  })
  expect(runs).toHaveBeenCalledTimes(1)
})
