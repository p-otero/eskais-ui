import type { Refusal, ResourceAction } from "@eskais/app-sdk"

export const Role = { admin: "admin", viewer: "viewer" } as const
export type Role = (typeof Role)[keyof typeof Role]

export type User = { name: string; role: Role }

/** Why a role can't, in the request's language: `app.permissions` of the messages. */
export type PermissionWords = { adminOnly: string; readOnly: string }

const writes = new Set<string>(["create", "update", "remove", "restore"])

/** One permission rule for the server's session and the browser's, so both answer the same. */
export function canFor(role: Role, words: PermissionWords) {
  return (action: ResourceAction | string): boolean | Refusal => {
    if (action === "settings.read" && role !== Role.admin) return { allowed: false, reason: words.adminOnly }
    if (writes.has(action) && role === Role.viewer) return { allowed: false, reason: words.readOnly }
    return true
  }
}
