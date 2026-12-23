import type { Me } from "./schemas"

/** The permission names `GET /me` sends: an agent's role holds none, a manager's every one. */
export const Permission = { ordersApproveLarge: "orders.approveLarge" } as const

declare module "@eskais/app-sdk" {
  interface Register {
    permissions: typeof Permission
    user: Me
  }
}

/** Above it, only a manager approves an order. */
export const agentApprovalLimit = 1000

/** Waiting longer than this, a submitted order is overdue. */
export const approvalSla = 2 * 24 * 60 * 60 * 1000
