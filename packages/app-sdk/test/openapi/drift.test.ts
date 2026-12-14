import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import {
  ActionTargetKind,
  Aggregate,
  ApprovalDecision,
  ApprovalStatus,
  AuditOutcome,
  backendSession,
  CursorDirection,
  ExportFormat,
  NotificationAct,
  restApprovals,
  restAuditSink,
  restNotifications,
  restViews,
  SortDirection,
  springNotifications,
  TargetKind,
  TimeBucket,
  ViewAudience,
  type AuditEntry,
  type CallContext,
  type Query,
  type Resource,
  type SavedView,
} from "../../src/index.ts"
import { isRecord, isString } from "../../src/core/guards.ts"
import { openApiDocument } from "../../src/openapi/index.ts"
import {
  activate,
  app,
  assign,
  changePlan,
  customerStatus,
  customers,
  messages,
  orders,
  products,
  tenant,
} from "../fixtures/apps/contract/app.ts"
import { bodyKeys, operationFor, operationsOf, paramsOf } from "./document-reader.ts"

const document = openApiDocument(app)

type Sent = { method: string; url: string; headers: Headers; body: unknown }
const sent: Sent[] = []

const builtInHeaders = new Set(["accept", "content-type", "authorization"])

beforeEach(() => {
  sent.length = 0
  vi.stubGlobal("fetch", (input: string | URL | Request, init: RequestInit = {}) => {
    const body: unknown = isString(init.body) ? JSON.parse(init.body) : undefined
    const url = input instanceof Request ? input.url : String(input)
    sent.push({ method: init.method ?? "GET", url, headers: new Headers(init.headers), body })
    return Promise.resolve(
      Response.json({ id: 1, items: [], user: { id: 1 }, unseen: 0, unread: 0, count: 0, value: 0 }),
    )
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const context: CallContext = {
  signal: new AbortController().signal,
  session: { user: { id: "ana" }, tenant: "acme", can: () => true, token: () => Promise.resolve("secret") },
}

async function recordRequests(...runs: (() => unknown)[]) {
  await Promise.allSettled(runs.map((run) => Promise.resolve().then(run)))
}

function undescribed({ method, url, headers, body }: Sent): string[] {
  const at = `${method} ${url}`
  const described = operationFor(document, method, url)
  if (!described) return [`${at}: no operation`]
  const params = paramsOf(described)
  const has = (place: string, name: string) =>
    params.some((param) => param.in === place && param.name.toLowerCase() === name.toLowerCase())
  const query = [...new Set(new URL(url, "https://app.example.com").searchParams.keys())]
  const content = described.operation.requestBody?.content
  const media = isRecord(content) ? content["application/json"] : undefined
  const keys = isRecord(media) ? bodyKeys(document, media.schema) : []
  return [
    ...query.filter((name) => !has("query", name)).map((name) => `${at}: query ${name}`),
    ...[...headers.keys()]
      .filter((name) => !builtInHeaders.has(name) && !has("header", name))
      .map((name) => `${at}: header ${name}`),
    ...(isRecord(body) ? Object.keys(body).filter((key) => !keys.includes(key)) : []).map(
      (key) => `${at}: body ${key}`,
    ),
  ]
}

const queryOf = <F>(filter: F, cursor = false): Query<F> => ({
  filter,
  search: "ana",
  sort: [{ field: "name", direction: SortDirection.asc }],
  size: 20,
  position: cursor ? { cursor: "next", direction: CursorDirection.forward } : { page: 2 },
})

async function callService<T, Id, F>(resource: Resource<T, Id, F>, id: Id, filter: F, input: Partial<T>) {
  const { service } = resource
  const changing = { ...context, version: service.capabilities.versioned === true ? 3 : undefined }
  const query = queryOf(filter)
  const all = { kind: TargetKind.query, filter, search: "ana", except: [id], count: 2 } as const
  const ids = { kind: TargetKind.ids, ids: [id] } as const
  await recordRequests(
    () => service.export?.(query, ExportFormat.csv, { ...context, columns: ["id"] }),
    () => service.list({ ...query, include: Object.keys(resource.relations) }, context),
    () => service.get(id, context),
    () => service.getMany?.([id], context),
    () => service.count?.(filter, { ...context, search: "ana" }),
    () => service.create?.(input, context),
    () => service.update?.(id, input, changing),
    () => service.remove?.(ids, changing),
    () => service.remove?.(all, context),
    () =>
      service.aggregate?.(
        { aggregate: Aggregate.count, bucket: { field: "createdAt", unit: TimeBucket.day }, filter, search: "ana" },
        context,
      ),
  )
  if (service.capabilities.restore === true)
    await recordRequests(
      () => service.restore?.(ids, context),
      () => service.restore?.(all, context),
    )
}

async function callServices() {
  const period = { from: "2026-01-01", to: "2026-01-31" }
  await callService(
    customers,
    7,
    { status: "active", countryId: "ES", createdAt: period },
    { name: "Ana", email: "ana@example.com" },
  )
  await callService(orders, 7, { customerId: 1, number: "A-1" }, { customerId: 1, number: "A-1", total: 12 })
  await callService(products, "p1", { name: "Pen", price: { min: 1, max: 2 } }, { name: "Pen", price: 1 })
  await recordRequests(() => customers.service.create?.({ name: "Ana" }, { ...context, idempotencyKey: "once" }))
}

async function callFeeds() {
  const page = { size: 20, position: { page: 2 } }
  const cursor = { size: 20, position: { cursor: "next", direction: CursorDirection.forward } }
  const post = { kind: "note", body: "Called back" } as const
  await recordRequests(
    () => customers.options.audit?.history?.list(7, page, context),
    () => messages.options.source.list(7, cursor, context),
    () => messages.options.source.post(7, post, context),
  )
}

const entry: AuditEntry = {
  id: "e1",
  at: "2026-12-12T10:00:00Z",
  actors: [{ kind: "person", id: "ana" }],
  tenant: "acme",
  resource: "customers",
  operation: "update",
  label: "Edit",
  ids: ["7"],
  input: {},
  outcome: AuditOutcome.done,
  detail: "Edited",
}

async function callGovernance() {
  const approvals = restApprovals("/api/approvals", { tenant })
  const audit = restAuditSink("/api/audit", { tenant })
  const person = { signal: context.signal, session: { user: undefined, ...context.session, can: () => true } }
  await recordRequests(
    () => approvals.list({ status: [ApprovalStatus.pending] }, context),
    () => approvals.decide("a1", ApprovalDecision.approve, { ...person, key: "k1", note: "Fine" }),
    () => audit.append(entry, context),
    () =>
      audit.list?.(
        {
          outcome: AuditOutcome.done,
          actor: "agent",
          actorId: "bot",
          resource: "customers",
          search: "ana",
          page: 1,
          size: 10,
        },
        context,
      ),
  )
}

const view: SavedView<object> = {
  id: "v1",
  label: "Blocked",
  resource: "customers",
  state: { filter: { status: "blocked" }, search: "ana" },
  shared: true,
  audience: [{ kind: ViewAudience.role, id: "support" }],
  owner: "ana",
  isDefault: false,
}

async function callStores() {
  const views = restViews("/api/views", { tenant })
  const session = backendSession()
  await recordRequests(
    () => views.list("customers", context),
    () => views.save(view, context),
    () => views.remove("v1", context),
    () => session.read(),
    () => session.signIn.execute({ kind: ActionTargetKind.none }, { email: "ana@example.com", password: "secret" }),
    () => session.signOut.execute({ kind: ActionTargetKind.none }),
    () => tenant.options.list(context),
  )
}

async function callNotifications() {
  const supports = Object.values(NotificationAct)
  const streams: string[] = []
  const openStream = (url: string) => {
    streams.push(url)
    return { addEventListener: () => {}, close: () => {} }
  }
  const inbox = restNotifications("/api/notifications", { supports, openStream, tenant })
  const spring = springNotifications("/api/notifications")
  const filter = { archived: false, read: false, unseen: true, kind: ["mention"] }
  const ids = { ids: ["n1"] }
  const until = { until: "2026-12-12T00:00:00Z" }
  await recordRequests(
    () => inbox.service.list({ ...queryOf(filter, true), search: undefined }, context),
    () => spring.service.list({ ...queryOf(filter), search: undefined }, context),
    () => inbox.service.get("n1", context),
    () => inbox.service.count?.(filter, context),
    () => inbox.markRead(ids, context),
    () => inbox.markRead(until, context),
    () => inbox.markSeen?.(until, context),
    () => inbox.markUnread?.(ids, context),
    () => inbox.archive?.(ids, context),
    () => inbox.unarchive?.(ids, context),
    () => inbox.snooze?.({ ...ids, ...until }, context),
    () => inbox.remove?.(ids, context),
    () => inbox.removeAll?.({ ...until, archived: true }, context),
    () => inbox.live?.subscribe({ emit: () => {}, ready: () => {}, fail: () => {} }, context),
  )
  for (const url of streams) sent.push({ method: "GET", url, headers: new Headers(), body: undefined })
}

async function callActions() {
  const row = {
    id: 7,
    name: "Ana",
    email: "ana@example.com",
    status: "active",
    countryId: "es",
    planId: "free",
  } as const
  const target = { kind: ActionTargetKind.row, row: { ...row, createdAt: "2026-01-01", deletedAt: null } } as const
  await recordRequests(
    () => activate.execute(target, undefined, context),
    () => changePlan.execute(target, { planId: "pro", from: "2026-01-01" }, { ...context, idempotencyKey: "k" }),
    () => assign.execute({ kind: ActionTargetKind.rows, rows: [target.row] }, { ownerId: 1 }, context),
    () => customerStatus.actions.suspend.execute(target, { reason: "Unpaid" }, context),
  )
}

describe("the document and the client", () => {
  test.each([
    ["restService and springService", callServices],
    ["restHistory and restThread", callFeeds],
    ["restApprovals and restAuditSink", callGovernance],
    ["restViews, backendSession and the tenants", callStores],
    ["restNotifications", callNotifications],
    ["the actions' requests", callActions],
  ])("%s: every request is described, with its query, headers and body", async (_name, run) => {
    await run()
    expect(sent.length).toBeGreaterThan(0)
    expect(sent.flatMap(undescribed)).toEqual([])
  })

  test("the client calls everything described, but for resources without a REST service and the server's actions", async () => {
    await Promise.all(
      [callServices, callFeeds, callGovernance, callStores, callNotifications, callActions].map((run) => run()),
    )
    const called = new Set(sent.map(({ method, url }) => operationFor(document, method, url)?.operation.operationId))
    const never = operationsOf(document).map(({ operation }) => operation.operationId)
    expect(never.filter((id) => !called.has(id))).toEqual([
      "plans_list",
      "plans_create",
      "plans_get",
      "plans_update",
      "plans_delete",
      "customers_block",
    ])
  })
})
