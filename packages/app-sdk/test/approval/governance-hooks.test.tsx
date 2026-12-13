import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import {
  ActionTargetKind,
  ActorKind,
  ApprovalStatus,
  AuditOutcome,
  defineApprovals,
  defineAudit,
  isApprovalRefusal,
  memoryAuditSink,
  memoryRouter,
  type Session,
} from "../../src/index.ts"
import {
  DataLayer,
  useAction,
  useAgentSession,
  useApprovalDecision,
  useApprovals,
  useAuditLog,
} from "../../src/react/index.ts"
import { governance, person, seed } from "./governance-fixtures.ts"

function setup(session: Session = person("Bea Gil")) {
  const fixtures = governance()
  const sink = memoryAuditSink()
  const audit = defineAudit({ sink, resources: [fixtures.orders] })
  const approvals = defineApprovals({ audit, rules: [{ actions: [fixtures.refund], when: ({ agent }) => agent }] })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  function wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer
        client={client}
        session={session}
        router={memoryRouter("/orders")}
        approvals={approvals}
        audit={audit}
        agent={{ id: "assistant", name: "Assistant", permissions: [fixtures.refund.id] }}
      >
        {children}
      </DataLayer>
    )
  }
  return { ...fixtures, sink, audit, approvals, wrapper }
}

describe("governance hooks", () => {
  test("an agent's run waits; the inbox lists it and a person's approval runs it once and empties the inbox", async () => {
    const { wrapper, refund, runs } = setup()
    const { result } = renderHook(
      () => ({
        agent: useAgentSession(),
        action: useAction(refund),
        inbox: useApprovals(),
        decision: useApprovalDecision(),
        log: useAuditLog(undefined, { actor: ActorKind.agent }),
      }),
      { wrapper },
    )
    expect(result.current.agent?.actors?.map((actor) => actor.name)).toEqual(["Assistant", "Bea Gil"])
    const error = await act(() =>
      result.current.action
        .run(
          { reason: "late" },
          { target: { kind: ActionTargetKind.row, row: seed[0]! }, session: result.current.agent },
        )
        .then(
          () => undefined,
          (failure: unknown) => failure,
        ),
    )
    expect(isApprovalRefusal(error)).toBe(true)
    await waitFor(() => {
      expect(result.current.inbox.approvals).toHaveLength(1)
    })
    const [pending] = result.current.inbox.approvals
    expect(pending?.status).toBe(ApprovalStatus.pending)
    expect(result.current.decision.check(pending!)).toBe(true)
    await waitFor(() => {
      expect(result.current.log.entries.map((entry) => entry.outcome)).toEqual([AuditOutcome.awaitingApproval])
    })

    await act(() => result.current.decision.approve(pending!))
    expect(runs).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(result.current.inbox.approvals).toEqual([])
    })
    expect(result.current.decision.decidingId).toBeUndefined()
  })

  test("an agent session can't decide, and the hook says why before anyone tries", async () => {
    const owner = person()
    const { wrapper, approvals, refund } = setup(owner.actAs!({ id: "assistant", name: "Assistant" }))
    await approvals
      .execute(
        refund,
        { kind: ActionTargetKind.row, row: seed[0]! },
        { reason: "late" },
        {
          session: owner.actAs!({ id: "assistant" }),
        },
      )
      .catch(() => undefined)
    const { result } = renderHook(() => ({ inbox: useApprovals(), decision: useApprovalDecision() }), { wrapper })
    await waitFor(() => {
      expect(result.current.inbox.approvals).toHaveLength(1)
    })
    expect(result.current.decision.check(result.current.inbox.approvals[0]!)).toEqual({
      allowed: false,
      reason: "only a person can decide an approval",
    })
  })

  test("a sink that can't list leaves the log empty and says so", () => {
    const { wrapper } = setup()
    const writeOnly = defineAudit({ sink: { append: () => Promise.resolve() } })
    const { result } = renderHook(() => useAuditLog(writeOnly), { wrapper })
    expect(result.current).toMatchObject({ listable: false, entries: [], isLoading: false })
  })
})
