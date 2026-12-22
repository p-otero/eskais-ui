import { describe, expect, test } from "vitest"

import { ActorKind, HttpMethod } from "../../src/index.ts"
import {
  AuditOutcome,
  auditRedacted,
  defineAudit,
  memoryAuditSink,
  restAuditSink,
  type AuditEntry,
} from "../../src/entry/history.ts"
import { governance, person } from "./governance-fixtures.ts"

const background = { signal: new AbortController().signal }

describe("defineAudit", () => {
  test("replaces secret fields: the resource's passwords and the paths it's told to", async () => {
    const { orders } = governance()
    const sink = memoryAuditSink()
    const audit = defineAudit({ sink, resources: [orders], redact: ["card.number"], now: () => 5 })
    const entry = await audit.record({
      session: person(),
      resource: "orders",
      operation: "update",
      input: { number: "A-9", pin: "9999", card: { number: "4111", holder: "Ana" } },
      outcome: AuditOutcome.done,
    })
    expect(entry.input).toEqual({ number: "A-9", pin: auditRedacted, card: { number: auditRedacted, holder: "Ana" } })
    expect(entry).toMatchObject({
      at: "1970-01-01T00:00:00.005Z",
      tenant: "north",
      actors: [{ kind: ActorKind.person, id: "ana-ruiz" }],
    })
    expect(audit.redact([{ pin: "1" }, { pin: "2" }], "orders")).toEqual([
      { pin: auditRedacted },
      { pin: auditRedacted },
    ])
  })

  test("the memory sink is append-only: frozen entries, newest first, filtered and paged", async () => {
    const sink = memoryAuditSink()
    const audit = defineAudit({ sink })
    const agent = person().actAs!({ id: "assistant", name: "Assistant" })
    await audit.record({ session: person(), operation: "create", resource: "orders", outcome: AuditOutcome.done })
    await audit.record({ session: agent, operation: "orders.refund", label: "Refund", outcome: AuditOutcome.refused })
    await audit.record({
      session: agent,
      operation: "remove",
      resource: "orders",
      outcome: AuditOutcome.pending,
    })
    const [newest] = sink.entries()
    expect(Object.isFrozen(newest)).toBe(true)
    expect(Object.keys(sink)).not.toContain("update")
    const agents = await audit.list({ actor: ActorKind.agent })
    expect(agents.items.map((entry) => entry.operation)).toEqual(["remove", "orders.refund"])
    expect((await audit.list({ outcome: AuditOutcome.refused })).items.map((entry) => entry.label)).toEqual(["Refund"])
    expect((await audit.list({ search: "assistant" })).total).toBe(2)
    expect((await audit.list({ actorId: "ana-ruiz", size: 1, page: 2 })).items.map((entry) => entry.operation)).toEqual(
      ["orders.refund"],
    )
  })

  test("a sink that only writes can't list, and says so", async () => {
    const written: AuditEntry[] = []
    const audit = defineAudit({
      sink: {
        append: (entry) => {
          written.push(entry)
          return Promise.resolve()
        },
      },
    })
    await audit.record({ operation: "create", outcome: AuditOutcome.done })
    expect(written).toHaveLength(1)
    expect(audit.listable).toBe(false)
    await expect(audit.list({})).rejects.toThrow("The audit sink of audit doesn't list.")
  })

  test("restAuditSink posts entries and reads pages with the filters as params", async () => {
    const calls: string[] = []
    const sink = restAuditSink("/api/audit", {
      fetch: (input, init) => {
        calls.push(`${init?.method ?? "GET"} ${String(input)}`)
        const entry = {
          id: "e1",
          at: "2026-12-12T10:00:00Z",
          actors: [],
          operation: "create",
          outcome: AuditOutcome.done,
        }
        return Promise.resolve(
          Response.json(init?.method === HttpMethod.post ? null : { items: [entry, { junk: true }], total: 1 }),
        )
      },
    })
    const audit = defineAudit({ sink })
    await audit.record({ operation: "create", outcome: AuditOutcome.done }, background)
    const page = await audit.list({ outcome: AuditOutcome.done, actor: ActorKind.agent, search: "refund", size: 10 })
    expect(page.items.map((entry) => entry.id)).toEqual(["e1"])
    expect(calls).toEqual(["POST /api/audit", "GET /api/audit?outcome=done&actor=agent&q=refund&size=10&page=1"])
  })
})
