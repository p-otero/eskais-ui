import { msg, type CanAnswer, type CanContext } from "@eskais/app-sdk"

export const Role = {
  admin: "admin",
  manager: "manager",
  clerk: "clerk",
  viewer: "viewer",
} as const
export type Role = (typeof Role)[keyof typeof Role]

export const roles: readonly Role[] = [Role.admin, Role.manager, Role.clerk, Role.viewer]

/** What the shop's backend sends in `GET /me`, by name. */
export const Permission = {
  write: "shop.write",
  approveOrders: "orders.approve",
  approveAnyTotal: "orders.approveAnyTotal",
} as const

const held: Readonly<Record<Role, readonly string[]>> = {
  [Role.admin]: Object.values(Permission),
  [Role.manager]: [Permission.write, Permission.approveOrders],
  [Role.clerk]: [Permission.write],
  [Role.viewer]: [],
}

export type User = { name: string; role: Role; permissions: readonly string[] }

/** The person of `role`, with the permissions the backend would send for it. */
export const userOf = (role: Role): User => ({ name: "Ana Ruiz", role, permissions: held[role] })

/** The largest order a manager approves at once; a larger one waits for an administrator. */
export const approvalLimit = 1_500

export const readOnly = { allowed: false, reason: msg("demo.permissions.readOnly") }

/** Everyone reads; clerks, managers and administrators also write. A viewer's refusal says the role can only look. */
export const writes = ({ has }: CanContext): CanAnswer => has(Permission.write) || readOnly

/** `first`, and `then` once it allows. */
export const both = (first: CanAnswer, then: () => CanAnswer): CanAnswer => (first === true ? then() : first)
