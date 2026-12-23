import { describe, expect, test } from "vitest"

import { betterAuthPermissions, betterAuthSession } from "../../src/session/better-auth.ts"
import {
  betterAuthServerSession,
  betterAuthUser,
  type BetterAuthPermissions,
  type BetterAuthSessionData,
} from "../../src/entry/auth.ts"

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
  test("reads the user and organization, and has asks the roles' access control", () => {
    const support = betterAuthSession(data("support", "org-1"), { roles })
    expect(support.user).toMatchObject({ id: "u1" })
    expect(support.tenant).toBe("org-1")
    expect(support.has("customers.list")).toBe(true)
    expect(support.has("customers.remove")).toBe(false)
    expect(support.has("customers.block")).toBe(false)
    const both = betterAuthSession(data("support, admin"), { roles })
    expect(both.has("customers.block")).toBe(true)
    expect(both.has("settings.read")).toBe(true)
  })

  test("a role from the organization's member, and checkRolePermission", () => {
    const asked: unknown[] = []
    const member = betterAuthSession(data("user"), {
      role: () => "owner",
      checkRolePermission: (input) => {
        asked.push(input)
        return input.permissions.invoices?.includes("create") === true
      },
    })
    expect(member.has("invoices.create")).toBe(true)
    expect(member.has("invoices.remove")).toBe(false)
    expect(asked[0]).toEqual({ role: "owner", permissions: { invoices: ["create"] } })
  })

  test("nobody signed in holds nothing, and neither does a name with no resource", () => {
    expect(betterAuthSession(null, { roles }).has("customers.list")).toBe(false)
    expect(betterAuthSession(data("admin"), { roles }).has("list")).toBe(false)
    expect(betterAuthSession(data("user")).has("customers.remove")).toBe(false)
    expect(betterAuthPermissions("list")).toBeUndefined()
    expect(betterAuthPermissions("orders.cancel")).toEqual({ orders: ["cancel"] })
  })

  test("a permission name maps to another statement when the app says how", () => {
    const session = betterAuthSession(data("support"), {
      roles,
      permissions: (permission) => (permission === "crm.read" ? { customers: ["get"] } : undefined),
    })
    expect(session.has("crm.read")).toBe(true)
    expect(session.has("customers.list")).toBe(false)
  })

  test("the user for the DataLayer carries the app's permissions their roles grant", () => {
    const Permission = { customersList: "customers.list", customersBlock: "customers.block" } as const
    expect(betterAuthUser(null, Permission, { roles })).toBeNull()
    expect(betterAuthUser(data("support"), Permission, { roles })).toEqual({
      id: "u1",
      name: "Ana",
      role: "support",
      permissions: ["customers.list"],
    })
    expect(betterAuthUser(data("admin"), Permission, { roles })?.permissions).toEqual([
      "customers.list",
      "customers.block",
    ])
  })

  test("the server reads getSession with the headers", async () => {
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
    expect(server.has("customers.create")).toBe(false)
    expect(server.has("customers.get")).toBe(true)
  })
})
