// The workspace's billing backend, faked in memory: members, projects, invoices and the one subscription, with the
// plan change and the seat limit the server enforces.
import { createFakeRest, json, type Collections, type FakeBackend } from "@adoption/harness/fake-rest"

import { plans, type PlanId } from "../src/billing/plans"

export type Backend = FakeBackend

const planOf = (data: Collections) => (data.subscription?.[0]?.plan ?? "free") as PlanId

function changePlan(request: Request, url: URL, body: unknown, data: Collections) {
  if (request.method !== "POST" || !/^\/api\/subscription\/\d+\/change$/.test(url.pathname)) return undefined
  const next = (body as { plan: PlanId }).plan
  const limits = plans[next]
  const members = data.members?.length ?? 0
  const projects = data.projects?.length ?? 0
  if (members > limits.seats)
    return json(422, {
      message: `You have ${String(members)} members; that plan allows ${String(limits.seats)}.`,
      code: "over_quota",
    })
  if (projects > limits.projects)
    return json(422, {
      message: `You have ${String(projects)} projects; that plan allows ${String(limits.projects)}.`,
      code: "over_quota",
    })
  const subscription = data.subscription![0]!
  subscription.plan = next
  return json(200, subscription)
}

function seatLimit(request: Request, url: URL, _body: unknown, data: Collections) {
  if (request.method !== "POST" || url.pathname !== "/api/members") return undefined
  return (data.members?.length ?? 0) >= plans[planOf(data)].seats
    ? json(422, { message: "Your plan has no seats left.", code: "over_quota" })
    : undefined
}

function retryPayment(request: Request, url: URL, _body: unknown, data: Collections) {
  const match = /^\/api\/invoices\/(\d+)\/retry$/.exec(url.pathname)
  if (request.method !== "POST" || match === null) return undefined
  const invoice = data.invoices?.find((row) => String(row.id) === match[1])
  if (invoice === undefined) return json(404, { message: "Not found.", code: "not_found" })
  invoice.status = "paid"
  return json(200, invoice)
}

export function createBackend(): Backend {
  return createFakeRest(
    {
      subscription: [{ id: 1, plan: "free", renewsAt: "2027-01-01", cardLast4: "4242" }],
      members: [
        { id: 1, name: "Ana Ruiz", email: "ana@studio.test", role: "owner" },
        { id: 2, name: "Luis Paz", email: "luis@studio.test", role: "admin" },
        { id: 3, name: "Eva Sol", email: "eva@studio.test", role: "member" },
      ],
      projects: [
        { id: 1, name: "Website" },
        { id: 2, name: "Mobile app" },
      ],
      invoices: [
        { id: 1, number: "INV-0001", amount: 4900, status: "paid", issuedAt: "2026-09-01" },
        { id: 2, number: "INV-0002", amount: 4900, status: "paid", issuedAt: "2026-10-01" },
        { id: 3, number: "INV-0003", amount: 4900, status: "failed", issuedAt: "2026-11-01" },
      ],
    },
    { routes: [changePlan, seatLimit, retryPayment] },
  )
}
