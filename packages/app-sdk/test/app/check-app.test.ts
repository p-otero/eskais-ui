import { z } from "zod"
import { describe, expect, test } from "vitest"

import {
  AppProblemCode,
  checkApp,
  defineAction,
  defineApp,
  defineLocale,
  defineLocales,
  defineNav,
  definePermissions,
  defineResource,
  defineTenant,
  isApp,
  memoryService,
  ProblemSeverity,
  restService,
  TenantLocation,
  TenantTransport,
  type AppProblem,
  type TenantRecord,
} from "../../src/index.ts"
import { app as broken } from "../fixtures/apps/broken/app.ts"
import { app as clean } from "../fixtures/apps/clean/app.ts"

const found = (problems: readonly AppProblem[]) =>
  problems.map((problem) => [
    problem.severity,
    problem.code,
    problem.resource ?? problem.action ?? problem.item ?? problem.key,
  ])

const row = z.object({ id: z.number(), title: z.string() })
type Row = z.infer<typeof row>

function minimal(options: { tenant?: boolean; transport?: boolean } = {}) {
  const tenant = defineTenant({
    location: { kind: TenantLocation.path },
    list: () => Promise.resolve<TenantRecord[]>([]),
    send: { transport: TenantTransport.query },
  })
  const notes = defineResource<Row>()({
    key: "notes",
    schema: row,
    service:
      options.transport === true
        ? restService<Row, number>("/api/notes", { tenant })
        : memoryService(row, { rows: [] }),
  })
  const tags = defineResource<Row>()({ key: "tags", schema: row, service: memoryService(row, { rows: [] }) })
  const permissions = definePermissions({
    operations: { all: "all" },
    uses: { list: "all" },
    roles: () => "admin",
    rules: { roles: { admin: { all: true } } },
  })
  return defineApp({
    resources: [notes, tags],
    nav: defineNav({ items: [] }),
    permissions,
    ...(options.tenant === true ? { tenant, shared: [tags] } : {}),
    i18n: defineLocales({
      locales: [defineLocale("en", { messages: { fields: { title: "Title" } } })],
      default: "en",
    }),
  })
}

describe("defineApp", () => {
  test("gathers the resources' actions once, with the app's own first", () => {
    expect(isApp(clean)).toBe(true)
    expect(isApp(clean.nav)).toBe(false)
    expect(clean.id).toBe("app")
    expect(clean.actions.map((action) => action.id)).toEqual(["orders.cancel"])
    expect(clean.resource("orders")?.key).toBe("orders")
    expect(clean.resource("nothing")).toBeUndefined()
  })

  test("serviceOf prefers the server's service by key; tenantScoped leaves shared resources out", () => {
    const app = minimal({ tenant: true })
    const [notes, tags] = app.resources
    const server = memoryService(row, { rows: [] })
    const withServer = defineApp({ ...app.options, services: { notes: server } })
    expect(withServer.serviceOf(notes!)).toBe(server)
    expect(withServer.serviceOf(tags!)).toBe(tags!.service)
    expect(app.tenantScoped(notes!)).toBe(true)
    expect(app.tenantScoped(tags!)).toBe(false)
    expect(minimal().tenantScoped(notes!)).toBe(false)
  })
})

describe("checkApp", () => {
  test("passes an app whose definitions are complete", () => {
    expect(checkApp(clean)).toEqual([])
  })

  test("reports what the definitions leave open, deterministically", () => {
    const problems = checkApp(broken)
    expect(found(problems)).toEqual([
      [ProblemSeverity.error, AppProblemCode.resourceWithoutPermissions, "orders"],
      [ProblemSeverity.warning, AppProblemCode.unknownRuleResource, "ghosts"],
      [ProblemSeverity.warning, AppProblemCode.actionWithoutPermission, "orders.delete"],
      [ProblemSeverity.warning, AppProblemCode.actionWithoutPermission, "export"],
      [ProblemSeverity.warning, AppProblemCode.actionWithoutPermission, "orders.archive"],
      [ProblemSeverity.error, AppProblemCode.actionLabel, "orders.delete"],
      [ProblemSeverity.error, AppProblemCode.actionLabel, "export"],
      [ProblemSeverity.warning, AppProblemCode.literalLabel, "orders.archive"],
      [ProblemSeverity.warning, AppProblemCode.refusalWithoutReason, "invoices"],
      [ProblemSeverity.error, AppProblemCode.navMissingResource, "customers"],
      [ProblemSeverity.error, AppProblemCode.navMissingResource, "reports"],
      [ProblemSeverity.error, AppProblemCode.destructiveWithoutConfirm, "orders.delete"],
      [ProblemSeverity.error, AppProblemCode.fieldLabel, "orders"],
      [ProblemSeverity.error, AppProblemCode.tenantTransport, "orders"],
    ])
    expect(problems.find((problem) => problem.code === AppProblemCode.fieldLabel)).toMatchObject({
      key: "resources.orders.fields.total",
      locales: ["fr"],
    })
    expect(problems.find((problem) => problem.code === AppProblemCode.actionLabel)).toMatchObject({
      action: "orders.delete",
      key: "resources.orders.actions.delete",
      locales: ["fr"],
    })
    expect(checkApp(broken)).toEqual(problems)
  })

  test("a service that sends the tenant passes; one that sends it without a tenant in the app is reported", () => {
    expect(found(checkApp(minimal({ tenant: true })))).toEqual([
      [ProblemSeverity.error, AppProblemCode.tenantTransport, "notes"],
    ])
    expect(checkApp(minimal({ tenant: true, transport: true }))).toEqual([])
    expect(found(checkApp(minimal({ transport: true })))).toEqual([
      [ProblemSeverity.warning, AppProblemCode.tenantUndeclared, "notes"],
    ])
  })

  test("an action's request needs a service that sends it and a value for each name in its path", () => {
    const base = minimal()
    const [notes] = base.resources
    const { request: _request, ...silent } = memoryService(row, { rows: [] })
    const drafts = defineResource<Row>()({ key: "drafts", schema: row, service: silent })
    const actions = [
      defineAction({ id: "notes.pin", resource: notes!, request: { path: "{id}/pin/{title}" } }),
      defineAction({ id: "notes.share", resource: notes!, request: { path: "{id}/share/{userId}" } }),
      defineAction({
        id: "notes.assign",
        resource: notes!,
        input: z.object({ userId: z.string() }),
        request: { path: "{id}/assign/{userId}" },
      }),
      defineAction({ id: "drafts.send", resource: drafts, request: { path: "{id}/send" } }),
    ]
    const problems = checkApp(defineApp({ ...base.options, actions })).filter(
      (problem) => problem.code === AppProblemCode.actionRequest,
    )
    expect(found(problems)).toEqual([
      [ProblemSeverity.error, AppProblemCode.actionRequest, "notes.share"],
      [ProblemSeverity.error, AppProblemCode.actionRequest, "drafts.send"],
    ])
    expect(problems[0]?.message).toContain("userId")
  })

  test("an undo stands for a confirmation, and confirm: false is a warning", () => {
    const base = minimal()
    const [notes] = base.resources
    const undone = defineAction<Row>({
      id: "notes.remove",
      resource: notes!,
      run: async () => {},
      undo: async () => {},
    })
    const unconfirmed = defineAction<Row>({ id: "notes.purge", resource: notes!, confirm: false, run: async () => {} })
    const problems = checkApp(defineApp({ ...base.options, actions: [undone, unconfirmed] }))
    expect(problems.filter((problem) => problem.code === AppProblemCode.destructiveWithoutConfirm)).toEqual([
      expect.objectContaining({ severity: ProblemSeverity.warning, action: "notes.purge" }),
    ])
  })
})
