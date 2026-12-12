import type { ResourceAction } from "../core/constants.ts"
import { isObject } from "../core/guards.ts"
import type { Refusal } from "../core/refusal.ts"

export type PermissionSubject = { resource: string; row?: unknown }

export interface Session<User = unknown> {
  user: User | null
  /** The active tenant's id (`defineTenant`): it scopes every cached read, draft, saved view and job. */
  tenant?: string | undefined
  /** @deprecated Read `tenant`; it holds the same id. */
  organization?: string | undefined
  token?(): Promise<string | undefined>
  can(action: ResourceAction | string, subject?: PermissionSubject): boolean | Refusal
  subscribe?(listener: () => void): () => void
}

export type SessionOptions<User> = {
  user: User | null
  tenant?: string | undefined
  /** @deprecated Pass `tenant`. */
  organization?: string | undefined
  token?: () => Promise<string | undefined>
  /** Allows everything when left out. */
  can?: (action: ResourceAction | string, subject?: PermissionSubject) => boolean | Refusal
  subscribe?: (listener: () => void) => () => void
}

const allowAll = () => true

export function createSession<User>(options: SessionOptions<User>): Session<User> {
  const tenant = options.tenant ?? options.organization
  return {
    user: options.user,
    tenant,
    organization: tenant,
    can: options.can ?? allowAll,
    ...(options.token ? { token: options.token } : {}),
    ...(options.subscribe ? { subscribe: options.subscribe } : {}),
  }
}

export type CaslAbilityLike = {
  can(action: string, subject: unknown, field?: string): boolean
  relevantRuleFor?(action: string, subject: unknown): { reason?: string | undefined } | null | undefined
  on?(event: string, listener: () => void): () => void
}

export type CaslSessionOptions<User> = {
  user: User | null
  tenant?: string | undefined
  /** @deprecated Pass `tenant`. */
  organization?: string | undefined
  token?: () => Promise<string | undefined>
  /** By default the row gets a `__caslSubjectType__`. */
  subject?: (resource: string, row: unknown) => unknown
}

function caslSubject(resource: string, row: unknown) {
  if (row === undefined || row === null) return resource
  return isObject(row) ? { ...row, __caslSubjectType__: resource } : row
}

/** A rule's `because(...)` reason becomes the refusal's reason. */
export function fromCasl<User>(ability: CaslAbilityLike, options: CaslSessionOptions<User>): Session<User> {
  const subjectOf = options.subject ?? caslSubject
  const tenant = options.tenant ?? options.organization
  return {
    user: options.user,
    tenant,
    organization: tenant,
    ...(options.token ? { token: options.token } : {}),
    can(action, subject) {
      const target = subject ? subjectOf(subject.resource, subject.row) : "all"
      if (ability.can(action, target)) return true
      const reason = ability.relevantRuleFor?.(action, target)?.reason
      return reason === undefined ? false : { allowed: false, reason }
    },
    ...(ability.on ? { subscribe: (listener: () => void) => ability.on?.("updated", listener) ?? (() => {}) } : {}),
  }
}
