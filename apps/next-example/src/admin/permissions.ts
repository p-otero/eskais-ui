import { definePermissions, msg, ResourceAction } from "@eskais/app-sdk"

import type { Order } from "./schemas"

/** What this app's roles can do: read, write (create, edit and delete), approve orders and configure the app. */
export const Op = { read: "read", write: "write", approve: "approve", configure: "configure" } as const
export type Op = (typeof Op)[keyof typeof Op]

export const Role = { admin: "admin", manager: "manager", clerk: "clerk", viewer: "viewer" } as const
export type Role = (typeof Role)[keyof typeof Role]

export const roles: readonly Role[] = [Role.admin, Role.manager, Role.clerk, Role.viewer]

export function isRole(value: unknown): value is Role {
  return roles.some((role) => role === value)
}

export type User = { name: string; role: Role }

/** What the session carries to the browser: plain JSON, read on the server from the auth cookie. */
export type Claims = { role: Role }

/** The largest order a manager approves; an administrator approves any. */
export const approvalLimit = 5_000

const readOnly = { allowed: false, reason: msg("permissions.readOnly") } as const
const adminOnly = { allowed: false, reason: msg("permissions.adminOnly") } as const

// Spec: one definition for the server's session and the browser's, so a hidden button and a refused request agree.
export const permissions = definePermissions({
  operations: Op,
  uses: {
    [ResourceAction.list]: Op.read,
    [ResourceAction.get]: Op.read,
    [ResourceAction.export]: Op.read,
    [ResourceAction.create]: Op.write,
    [ResourceAction.update]: Op.write,
    [ResourceAction.remove]: Op.write,
    [ResourceAction.restore]: Op.write,
    [ResourceAction.import]: Op.write,
    "settings.read": Op.configure,
  },
  roles: (claims: Claims) => claims.role,
  rules: {
    roles: {
      [Role.admin]: { read: true, write: true, approve: true, configure: true },
      [Role.manager]: { read: true, write: true, approve: true, configure: () => adminOnly },
      [Role.clerk]: { read: true, write: true, configure: () => adminOnly },
      [Role.viewer]: { read: true, write: () => readOnly, configure: () => adminOnly },
    },
    resources: {
      orders: {
        approve: (context, row?: Order) =>
          row === undefined ||
          context.roles.includes(Role.admin) ||
          row.total <= approvalLimit || {
            allowed: false,
            reason: msg("permissions.overLimit", { limit: approvalLimit }),
          },
      },
    },
  },
})
