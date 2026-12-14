import {
  ActorKind,
  AuditOutcome,
  auditRedacted,
  defineAudit,
  defineLocale,
  memoryAuditSink,
  type AuditEntry,
} from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { useState } from "react"

import { ResourceAuditLog } from "@/components/ui/resource-audit-log"

const ana = { kind: ActorKind.person, id: "u1", name: "Ana Ruiz" }
const leo = { kind: ActorKind.person, id: "u2", name: "Leo Gil" }
const assistant = { kind: ActorKind.agent, id: "assistant", name: "Assistant" }

const entries: AuditEntry[] = [
  {
    id: "e4",
    at: "2026-12-11T15:20:00Z",
    actors: [assistant, ana],
    resource: "orders",
    operation: "orders.refund",
    label: "Refund SO-1042",
    input: { reason: "Damaged on arrival" },
    outcome: AuditOutcome.awaitingApproval,
  },
  {
    id: "e3",
    at: "2026-12-11T14:02:00Z",
    actors: [ana],
    resource: "customers",
    operation: "update",
    label: "Update Acme",
    input: { email: "hello@acme.example", password: auditRedacted },
    outcome: AuditOutcome.done,
  },
  {
    id: "e2",
    at: "2026-12-11T11:47:00Z",
    actors: [leo],
    resource: "orders",
    operation: "remove",
    label: "Delete SO-1038",
    outcome: AuditOutcome.refused,
    detail: "A paid order can't be deleted.",
  },
  {
    id: "e1",
    at: "2026-12-11T09:30:00Z",
    actors: [leo],
    resource: "orders",
    operation: "orders.ship",
    label: "Ship SO-1031",
    outcome: AuditOutcome.failed,
    detail: "The carrier didn't answer.",
  },
]

const audit = defineAudit({ sink: memoryAuditSink(entries) })
const locale = defineLocale("en", { base: en })

export default function ResourceAuditLogDemo() {
  const [client] = useState(() => new QueryClient())
  return (
    <DataLayer client={client} locale={locale} audit={audit}>
      <ResourceAuditLog className="w-full max-w-2xl" />
    </DataLayer>
  )
}
