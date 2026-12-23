// The back office's backend, faked in memory: REST collections for customers and orders, the signed-in person's
// `GET /me`, and the approval of an order, which it holds for a second manager above €10,000.
import { createFakeRest, json, type FakeBackend, type Route } from "@adoption/harness/fake-rest"

import { agentApprovalLimit, Permission } from "../src/admin/permissions"
import type { Me } from "../src/admin/schemas"

export type Backend = FakeBackend & {
  /** Who the next requests come from, as a session cookie would say. */
  signIn: (id: string) => Me
}

/** Above it, an order needs two managers' approvals. */
const quorumLimit = 10_000
const quorumSize = 2

const Role = { agent: "agent", manager: "manager" } as const
type Role = (typeof Role)[keyof typeof Role]

const rolePermissions: Record<Role, string[]> = {
  agent: [],
  manager: [Permission.ordersApproveLarge],
}

const people = [
  { id: "u1", name: "Ana Ruiz", role: Role.agent },
  { id: "u2", name: "Marta Gil", role: Role.manager },
  { id: "u3", name: "Luis Paz", role: Role.manager },
]

const meOf = (id: string): Me => {
  const person = people.find((candidate) => candidate.id === id)
  if (person === undefined) throw new Error(`No person ${id}`)
  return { id: person.id, name: person.name, permissions: rolePermissions[person.role] }
}

function approval(signedIn: () => Me): Route {
  return (request, url, _body, data) => {
    const id = /^\/api\/orders\/(\d+)\/approve$/.exec(url.pathname)?.[1]
    if (request.method !== "POST" || id === undefined) return undefined
    const order = data.orders?.find((row) => row.id === Number(id))
    if (order === undefined) return json(404, { message: "Not found.", code: "not_found" })
    const me = signedIn()
    const total = Number(order.total)
    if (total > agentApprovalLimit && !me.permissions.includes(Permission.ordersApproveLarge))
      return json(403, { message: "Orders over €1,000 need a manager.", code: "forbidden" })
    const approvedBy = order.approvedBy as string[]
    if (approvedBy.includes(me.id))
      return json(403, { message: "You already approved this order; it needs another manager.", code: "forbidden" })
    const approvers = [...approvedBy, me.id]
    order.approvedBy = approvers
    if (total > quorumLimit && approvers.length < quorumSize)
      return json(202, { reason: "Approved by you: it waits for a second manager." })
    order.status = "approved"
    return json(200, order)
  }
}

const day = 24 * 60 * 60 * 1000
const now = Date.now()
const ago = (days: number) => new Date(now - days * day).toISOString()

export function createBackend(): Backend {
  let signedIn = meOf("u1")
  const routes: Route[] = [
    (request, url) => (request.method === "GET" && url.pathname === "/api/me" ? json(200, signedIn) : undefined),
    approval(() => signedIn),
  ]
  const backend = createFakeRest(
    {
      customers: [
        { id: 1, name: "Acme Corp", email: "buyers@acme.test", tier: "key" },
        { id: 2, name: "Globex", email: "ap@globex.test", tier: "standard" },
        { id: 3, name: "Initech", email: "office@initech.test", tier: "standard" },
      ],
      orders: [
        {
          id: 1,
          number: "SO-1001",
          customerId: 1,
          total: 640,
          status: "submitted",
          submittedAt: ago(1),
          reason: "",
          approvedBy: [],
        },
        {
          id: 2,
          number: "SO-1002",
          customerId: 1,
          total: 4200,
          status: "submitted",
          submittedAt: ago(4),
          reason: "",
          approvedBy: [],
        },
        {
          id: 3,
          number: "SO-1003",
          customerId: 2,
          total: 1800,
          status: "approved",
          submittedAt: ago(6),
          reason: "",
          approvedBy: [],
        },
        {
          id: 4,
          number: "SO-1004",
          customerId: 3,
          total: 90,
          status: "draft",
          submittedAt: "",
          reason: "",
          approvedBy: [],
        },
        {
          id: 5,
          number: "SO-1005",
          customerId: 2,
          total: 12500,
          status: "submitted",
          submittedAt: ago(3),
          reason: "",
          approvedBy: [],
        },
      ],
    },
    {
      routes,
      validate: (collection, row) =>
        collection === "orders" && row.status === "rejected" && String(row.reason ?? "").trim().length < 3
          ? [{ field: "reason", message: "Say why the order is rejected." }]
          : undefined,
    },
  )
  return {
    ...backend,
    signIn: (id) => {
      signedIn = meOf(id)
      return signedIn
    },
  }
}
