import { spawnSync } from "node:child_process"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

import { describe, expect, expectTypeOf, test } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import {
  ActionTargetKind,
  allows,
  defineAction,
  defineLocale,
  defineNav,
  definePermissions,
  defineResource,
  GrantScope,
  hasRole,
  memoryRouter,
  memoryService,
  msg,
  navItem,
  permitted,
  refuse,
  ResourceAction,
  sessionPayload,
  type OperationOf,
  type RegisteredOperation,
} from "../../src/index.ts"

const Op = { read: "read", write: "write", approve: "approve", audit: "audit" } as const
const Role = { admin: "admin", clerk: "clerk", manager: "manager", viewer: "viewer" } as const

type Operation = (typeof Op)[keyof typeof Op]
type Claims = { id: string; roles: readonly string[]; grants?: Readonly<Record<string, readonly Operation[]>> }

const order = z.object({ id: z.number(), ownerId: z.string(), total: z.number(), status: z.string() })
type Order = z.infer<typeof order>

const permissions = definePermissions({
  operations: Op,
  uses: {
    create: Op.write,
    update: Op.write,
    remove: Op.write,
    list: Op.read,
    export: Op.read,
    "settings.open": Op.audit,
  },
  roles: (claims: Claims) => claims.roles,
  grants: (claims) => claims.grants,
  rules: {
    roles: {
      [Role.admin]: { read: true, write: true, approve: true, audit: true },
      [Role.manager]: { read: true, write: true, approve: true },
      [Role.clerk]: { read: true, write: true },
      [Role.viewer]: { read: true },
    },
    resources: {
      orders: {
        write: (context, row?: Order) =>
          context.roles.includes(Role.admin) ||
          row === undefined ||
          row.ownerId === context.claims.id || { allowed: false, reason: msg("orders.ownOnly") },
        approve: (_context, row?: Order) => row === undefined || row.total < 10_000,
      },
      settings: { read: hasRole(Role.admin) },
    },
  },
})

const clerk: Claims = { id: "u1", roles: [Role.clerk] }
const viewer: Claims = { id: "u2", roles: [Role.viewer] }
const manager: Claims = { id: "u3", roles: [Role.manager] }
const own: Order = { id: 1, ownerId: "u1", total: 120, status: "pending" }
const theirs: Order = { id: 2, ownerId: "u9", total: 120, status: "pending" }

describe("definePermissions", () => {
  test("the vocabulary is the app's: requires and check accept only its operations", () => {
    expectTypeOf(permissions.check).parameter(0).toEqualTypeOf<"read" | "write" | "approve" | "audit">()
    expectTypeOf<OperationOf<{ permissions: typeof permissions }>>().toEqualTypeOf<
      "read" | "write" | "approve" | "audit"
    >()
    expectTypeOf<RegisteredOperation>().toEqualTypeOf<string>()
    expect(permissions.operations).toBe(Op)
    // @ts-expect-error -- "delete" isn't one of the declared operations
    permissions.check("delete", { claims: clerk })
    definePermissions({
      operations: Op,
      // @ts-expect-error -- a use maps to a declared operation only
      uses: { create: "edit" },
    })
    definePermissions({
      operations: Op,
      uses: {},
      // @ts-expect-error -- a rule names a declared operation only
      rules: { roles: { admin: { export: true } } },
    })
  })

  test("uses map the built-in uses to operations, with get, restore and import following list, remove and create", () => {
    expect(permissions.operationOf(ResourceAction.create)).toBe(Op.write)
    expect(permissions.operationOf(ResourceAction.remove)).toBe(Op.write)
    expect(permissions.operationOf(ResourceAction.export)).toBe(Op.read)
    expect(permissions.operationOf(ResourceAction.get)).toBe(Op.read)
    expect(permissions.operationOf(ResourceAction.restore)).toBe(Op.write)
    expect(permissions.operationOf(ResourceAction.import)).toBe(Op.write)
    expect(permissions.operationOf(Op.approve)).toBe(Op.approve)
    expect(permissions.operationOf("settings.open")).toBe(Op.audit)
    expect(permissions.operationOf("orders.archive")).toBeUndefined()

    const session = permissions.session({ user: null, claims: viewer })
    expect(session.can(ResourceAction.list, { resource: "customers" })).toBe(true)
    expect(session.can(ResourceAction.update, { resource: "customers" })).toBe(false)
    expect(session.can("orders.archive", { resource: "orders" })).toBe(false)
  })

  test("roles grant, resources narrow, and a row rule answers per record with its reason in the locale", () => {
    const locale = defineLocale("es", { base: en, messages: { orders: { ownOnly: "Solo tus pedidos." } } })
    const session = permissions.session({ user: { name: "Ana" }, claims: clerk, locale })
    expect(session.can(ResourceAction.update, { resource: "orders" })).toBe(true)
    expect(session.can(ResourceAction.update, { resource: "orders", row: own })).toBe(true)
    expect(session.can(ResourceAction.update, { resource: "orders", row: theirs })).toEqual(refuse("Solo tus pedidos."))
    expect(session.can(Op.approve, { resource: "orders", row: own })).toBe(false)
    expect(permissions.check(Op.approve, { claims: manager, resource: "orders", row: own })).toBe(true)
    expect(
      permissions.check(Op.approve, {
        claims: manager,
        resource: "orders",
        row: { ...own, total: 20_000 },
        notAllowed: "No.",
      }),
    ).toEqual(refuse("No."))
    expect(permissions.check(Op.read, { claims: manager, resource: "settings" })).toEqual(refuse(""))
    expect(permissions.check(Op.read, { claims: { id: "a", roles: [Role.admin] }, resource: "settings" })).toBe(true)
    expect(permissions.check(Op.write, { claims: { id: "x", roles: [] } })).toEqual(refuse(""))
  })

  test("grants a server sent in the claims add to the roles, for one resource or every one", () => {
    const granted: Claims = { id: "u4", roles: [Role.viewer], grants: { orders: [Op.approve] } }
    expect(permissions.check(Op.approve, { claims: granted, resource: "orders" })).toBe(true)
    expect(permissions.check(Op.approve, { claims: granted, resource: "invoices" })).not.toBe(true)
    const everywhere: Claims = { id: "u5", roles: [], grants: { [GrantScope.everyResource]: [Op.write] } }
    expect(permissions.check(Op.write, { claims: everywhere, resource: "invoices" })).toBe(true)
  })

  test("otherwise gives a role's reason to every operation its rules don't name, and names still win", () => {
    const locale = defineLocale("es", {
      base: en,
      messages: { roles: { readOnly: "Tu rol solo puede consultar.", adminOnly: "Solo administración." } },
    })
    const readOnly = { allowed: false, reason: msg("roles.readOnly") } as const
    const adminOnly = { allowed: false, reason: msg("roles.adminOnly") } as const
    const roles = definePermissions({
      operations: Op,
      uses: { list: Op.read, update: Op.write, "orders.markPaid": Op.write },
      roles: (claims: Claims) => claims.roles,
      rules: {
        roles: {
          [Role.admin]: { read: true, write: true, approve: true, audit: true },
          [Role.clerk]: { read: true, write: true },
          [Role.viewer]: { read: true, audit: () => adminOnly },
        },
        otherwise: { [Role.viewer]: () => readOnly, [Role.manager]: true },
        resources: { orders: { approve: (_context, row?: Order) => row === undefined || row.total < 10_000 } },
      },
    })
    const session = roles.session({ user: null, claims: viewer, locale })
    const reading = refuse("Tu rol solo puede consultar.")
    expect(session.can(ResourceAction.list, { resource: "orders" })).toBe(true)
    expect(session.can(ResourceAction.update, { resource: "orders" })).toEqual(reading)
    expect(session.can("orders.markPaid", { resource: "orders", row: own })).toEqual(reading)
    expect(session.can(Op.approve, { resource: "orders", row: own })).toEqual(reading)
    expect(session.can(Op.audit)).toEqual(refuse("Solo administración."))
    expect(roles.check(Op.approve, { claims: clerk, resource: "orders", notAllowed: "No." })).toEqual(refuse("No."))
    expect(roles.check(Op.audit, { claims: manager })).toBe(true)
    expect(roles.check(Op.approve, { claims: manager, resource: "orders", row: { ...own, total: 20_000 } })).toEqual(
      refuse(""),
    )
    expect(roles.check(Op.approve, { claims: { id: "v", roles: [Role.viewer, Role.clerk] }, locale })).toEqual(reading)
  })

  test("without role rules every operation passes the roles, and resources still narrow", () => {
    const open = definePermissions({
      operations: Op,
      uses: { list: Op.read, update: Op.write },
      rules: { resources: { orders: { write: false } } },
    })
    const session = open.session({ user: null, claims: undefined })
    expect(session.can(ResourceAction.list, { resource: "orders" })).toBe(true)
    expect(session.can(ResourceAction.update, { resource: "orders" })).toBe(false)
    expect(session.can(ResourceAction.update, { resource: "customers" })).toBe(true)
  })

  test("resources, actions with requires, columns and nav items ask the session", () => {
    const service = memoryService(order, { rows: [own, theirs] })
    const orders = defineResource<Order>()({
      key: "orders",
      service,
      schema: order,
      columns: [{ key: "total" }, { key: "ownerId", requires: Op.audit }],
    })
    const approve = defineAction<Order>({
      id: "orders.approve",
      resource: orders,
      requires: Op.approve,
      run: () => Promise.resolve(),
    })
    const plain = defineAction<Order>({ id: "orders.archive", resource: orders, run: () => Promise.resolve() })
    const clerkSession = permissions.session({ user: null, claims: clerk })
    const managerSession = permissions.session({ user: null, claims: manager })

    expect(orders.check(ResourceAction.remove, theirs, clerkSession, "No permitido")).toEqual(refuse("orders.ownOnly"))
    expect(orders.check(ResourceAction.remove, own, clerkSession)).toBe(true)
    expect(approve.check({ kind: ActionTargetKind.row, row: own }, clerkSession, "No permitido")).toEqual(
      refuse("No permitido"),
    )
    expect(approve.check({ kind: ActionTargetKind.row, row: own }, managerSession)).toBe(true)
    expect(
      approve.check({ kind: ActionTargetKind.rows, rows: [own, { ...own, total: 50_000 }] }, managerSession, "No"),
    ).toEqual(refuse("No"))
    expect(plain.check({ kind: ActionTargetKind.none }, managerSession, "No")).toEqual(refuse("No"))

    expect(permitted(orders.columns(), clerkSession, orders).map((column) => column.key)).toEqual(["total"])
    const admin = permissions.session({ user: null, claims: { id: "a", roles: [Role.admin] } })
    expect(permitted(orders.columns(), admin, orders).map((column) => column.key)).toEqual(["total", "ownerId"])
    expect(allows(undefined, Op.audit)).toBe(true)
    expect(allows(clerkSession, undefined)).toBe(true)

    const nav = defineNav({
      router: memoryRouter("/orders"),
      session: clerkSession,
      items: [navItem(orders), { id: "settings", label: "Settings", to: "/settings", can: "settings.open" }],
    })
    expect(nav.visibleItems().map((item) => item.id)).toEqual(["orders"])
    expect(nav.checkPath("/orders")).toBe(true)
    expect(nav.checkPath("/orders/new")).toBe(true)
    expect(nav.checkPath("/settings", clerkSession, "No permitido")).toEqual(refuse("No permitido"))
    expect(nav.checkPath("/orders/new", permissions.session({ user: null, claims: viewer }), "No")).toEqual(
      refuse("No"),
    )
    expect(nav.checkPath("/settings", admin)).toBe(true)

    const asClerk = { session: clerkSession, notAllowed: "No permitido" }
    expect(orders.check(ResourceAction.remove, theirs, asClerk)).toEqual(refuse("orders.ownOnly"))
    expect(approve.check({ kind: ActionTargetKind.row, row: own }, asClerk)).toEqual(refuse("No permitido"))
    expect(plain.check({ kind: ActionTargetKind.none }, { session: managerSession })).toEqual(refuse(""))
    expect(nav.checkPath("/settings", asClerk)).toEqual(refuse("No permitido"))
    expect(nav.checkPath("/settings", { notAllowed: "No" })).toEqual(refuse("No"))
    expect(nav.checkPath("/settings", { session: admin })).toBe(true)
  })

  test("granted permissions take the refusal text as { notAllowed }, and still as a string", () => {
    const granted = permissions.for(manager)
    expect(granted.check(Op.read, { resource: "settings" }, { notAllowed: "No" })).toEqual(refuse("No"))
    expect(granted.check(Op.read, { resource: "settings" }, "No")).toEqual(refuse("No"))
    expect(granted.check(Op.read, { resource: "settings" })).toEqual(refuse(""))
  })

  test("a server's session goes to the browser as JSON and answers the same there", () => {
    const server = permissions.session({ user: { name: "Ana" }, claims: clerk, organization: "acme" })
    const sent = sessionPayload(server)
    expect(JSON.parse(JSON.stringify(sent))).toEqual(sent)
    const payload = structuredClone(sent)
    expect(payload).toEqual({ user: { name: "Ana" }, claims: clerk, tenant: "acme", organization: "acme" })
    const browser = permissions.session(payload!)
    for (const [use, row] of [
      [ResourceAction.update, own],
      [ResourceAction.update, theirs],
      [Op.approve, own],
      [ResourceAction.list, undefined],
    ] as const)
      expect(browser.can(use, { resource: "orders", row })).toEqual(server.can(use, { resource: "orders", row }))
    expect(sessionPayload(undefined)).toBeNull()
  })

  test("a registered vocabulary types every requires", () => {
    const here = import.meta.dirname
    const tsc = join(
      dirname(createRequire(join(here, "..", "..", "package.json")).resolve("typescript/package.json")),
      "bin",
      "tsc",
    )
    const project = join(here, "..", "fixtures", "register-operations", "tsconfig.json")
    const run = spawnSync(process.execPath, [tsc, "-p", project], { encoding: "utf8" })
    expect({ status: run.status, output: run.stdout + run.stderr }).toEqual({ status: 0, output: "" })
  }, 60_000)
})
