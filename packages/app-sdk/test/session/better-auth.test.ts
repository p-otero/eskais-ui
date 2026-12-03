import { describe, expect, test } from "vitest"

import {
  betterAuthPermissions,
  betterAuthServerSession,
  betterAuthSession,
  betterAuthStoreSession,
  ResourceAction,
  type BetterAuthPermissions,
  type BetterAuthSessionData,
} from "../../src/index.ts"

function role(statements: BetterAuthPermissions) {
  return {
    authorize(request: BetterAuthPermissions) {
      for (const [resource, actions] of Object.entries(request)) {
        const granted = statements[resource] ?? []
        if (!actions.every((action) => granted.includes(action)))
          return { success: false, error: `Not allowed to ${actions.join(", ")} ${resource}` }
      }
      return { success: true }
    },
  }
}

const roles = {
  admin: role({ customers: ["list", "get", "create", "update", "remove", "block"], settings: ["read"] }),
  support: role({ customers: ["list", "get"] }),
}

const data = (userRole: string, organization?: string): BetterAuthSessionData => ({
  user: { id: "u1", name: "Ana", role: userRole },
  session: { activeOrganizationId: organization ?? null },
})

describe("betterAuthSession", () => {
  test("reads the user and organization, and asks the roles' access control", () => {
    const support = betterAuthSession(data("support", "org-1"), { roles })
    expect(support.user).toMatchObject({ id: "u1" })
    expect(support.organization).toBe("org-1")
    expect(support.can(ResourceAction.list, { resource: "customers" })).toBe(true)
    expect(support.can(ResourceAction.remove, { resource: "customers" })).toEqual({
      allowed: false,
      reason: "Not allowed to remove customers",
    })
    expect(support.can("customers.block", { resource: "customers" })).toMatchObject({ allowed: false })
    const both = betterAuthSession(data("support, admin"), { roles })
    expect(both.can("customers.block")).toBe(true)
    expect(both.can("settings.read")).toBe(true)
  })

  test("a role from the organization's member, checkRolePermission, and a fixed denial", () => {
    const asked: unknown[] = []
    const member = betterAuthSession(data("user"), {
      role: () => "owner",
      checkRolePermission: (input) => {
        asked.push(input)
        return input.permissions.invoices?.includes("create") === true
      },
      denied: "Ask an owner.",
    })
    expect(member.can(ResourceAction.create, { resource: "invoices" })).toBe(true)
    expect(member.can(ResourceAction.remove, { resource: "invoices" })).toEqual({
      allowed: false,
      reason: "Ask an owner.",
    })
    expect(asked[0]).toEqual({ role: "owner", permissions: { invoices: ["create"] } })
  })

  test("nobody signed in is refused, and no access control allows a signed-in person", () => {
    expect(betterAuthSession(null).can(ResourceAction.list, { resource: "x" })).toBe(false)
    expect(betterAuthSession(null, { signedOut: "Sign in first." }).can("x.read")).toEqual({
      allowed: false,
      reason: "Sign in first.",
    })
    expect(betterAuthSession(data("user")).can(ResourceAction.remove, { resource: "x" })).toBe(true)
    expect(betterAuthPermissions("list")).toBeUndefined()
    expect(betterAuthPermissions("orders.cancel", { resource: "customers" })).toEqual({ orders: ["cancel"] })
  })

  test("the vanilla store stays live, and the server reads getSession with the headers", async () => {
    let current: BetterAuthSessionData = null
    const listeners = new Set<() => void>()
    const store = {
      get: () => ({ data: current }),
      subscribe(listener: () => void) {
        listeners.add(listener)
        listener()
        return () => listeners.delete(listener)
      },
    }
    const session = betterAuthStoreSession(store, { roles })
    let changes = 0
    const stop = session.subscribe?.(() => {
      changes += 1
    })
    expect(changes).toBe(0)
    expect(session.user).toBeNull()
    current = data("admin", "org-2")
    for (const listener of listeners) listener()
    expect(changes).toBe(1)
    expect(session.organization).toBe("org-2")
    expect(session.can(ResourceAction.remove, { resource: "customers" })).toBe(true)
    stop?.()
    let seen: Headers | undefined
    const server = await betterAuthServerSession(
      {
        api: {
          getSession: ({ headers }) => {
            seen = headers
            return Promise.resolve(data("support"))
          },
        },
      },
      new Headers({ cookie: "a=b" }),
      { roles },
    )
    expect(seen?.get("cookie")).toBe("a=b")
    expect(server.can(ResourceAction.create, { resource: "customers" })).toMatchObject({ allowed: false })
  })
})
