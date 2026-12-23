import { msg, type CanAnswer, type Capability, type Has } from "@eskais/app-sdk"
import { z } from "zod"

export const Role = { admin: "admin", manager: "manager", clerk: "clerk", viewer: "viewer" } as const
export type Role = (typeof Role)[keyof typeof Role]

export const roles: readonly Role[] = [Role.admin, Role.manager, Role.clerk, Role.viewer]

export function isRole(value: unknown): value is Role {
  return roles.some((role) => role === value)
}

/** What the backend lets a person do, by name: `GET /api/me` sends the ones they hold. */
export const Permission = {
  write: "records.write",
  ordersApprove: "orders.approve",
  ordersApproveAnyTotal: "orders.approveAnyTotal",
  ordersReassign: "orders.reassign",
  settingsManage: "settings.manage",
} as const
export type Permission = (typeof Permission)[keyof typeof Permission]

/** The backend's grant for each role. A manager's approval over `approvalLimit` waits for an administrator. */
export const permissionsOf: Readonly<Record<Role, readonly Permission[]>> = {
  [Role.admin]: Object.values(Permission),
  [Role.manager]: [Permission.write, Permission.ordersApprove, Permission.ordersReassign],
  [Role.clerk]: [Permission.write],
  [Role.viewer]: [],
}

export const user = z.object({
  id: z.number(),
  name: z.string(),
  role: z.enum(Role),
  permissions: z.array(z.string()),
})
export type User = z.infer<typeof user>

export const approvalLimit = 5_000

export const adminOnly: Capability = { allowed: false, reason: msg("permissions.adminOnly") }

const readOnly: Capability = { allowed: false, reason: msg("permissions.readOnly") }

/** `answer` for someone who writes; "Your role can only look." for anyone else. */
export const writing = (has: Has, answer: CanAnswer = true): CanAnswer => (has(Permission.write) ? answer : readOnly)

const writes = ({ has }: { readonly has: Has }): CanAnswer => writing(has)

/** A resource's `can`: everyone reads, writers write. */
export const writersOnly = { create: writes, update: writes, remove: writes, import: writes }
