import { backendSession } from "@eskais/app-sdk/auth"

import { isRole, type Role } from "./permissions"

export type Account = { id: number; name: string; email: string; role: Role }

function isAccount(value: unknown): value is Account {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    "name" in value &&
    "email" in value &&
    "role" in value &&
    typeof value.id === "number" &&
    typeof value.name === "string" &&
    typeof value.email === "string" &&
    isRole(value.role)
  )
}

export const account = backendSession<Account>({
  user: (body) => {
    const user: unknown = typeof body === "object" && body !== null && "user" in body ? body.user : undefined
    return isAccount(user) ? user : null
  },
})
