import type { ResourceAction } from "./constants.ts"
import { isObject } from "./guards.ts"
import type { Refusal } from "./refusal.ts"

export type PermissionSubject = { resource: string; row?: unknown }

/**
 * Who is asking and what they may do. It only reads: signing in or out and refreshing tokens stay in the auth
 * library. `can` is the one place permissions live; tables, forms, actions, navigation and agents ask it.
 */
export interface Session<User = unknown> {
  user: User | null
  organization?: string | undefined
  token?(): Promise<string | undefined>
  can(action: ResourceAction | string, subject?: PermissionSubject): boolean | Refusal
  /** Called when the user, the organization or the permissions change. */
  subscribe?(listener: () => void): () => void
}

export type SessionOptions<User> = {
  user: User | null
  organization?: string
  token?: () => Promise<string | undefined>
  /** Allows everything when left out. */
  can?: (action: ResourceAction | string, subject?: PermissionSubject) => boolean | Refusal
  subscribe?: (listener: () => void) => () => void
}

const allowAll = () => true

/** A session for your own auth: you give the user and the `can` function. */
export function createSession<User>(options: SessionOptions<User>): Session<User> {
  return {
    user: options.user,
    organization: options.organization,
    can: options.can ?? allowAll,
    ...(options.token ? { token: options.token } : {}),
    ...(options.subscribe ? { subscribe: options.subscribe } : {}),
  }
}

/** The part of a CASL `Ability` the session reads. */
export type CaslAbilityLike = {
  can(action: string, subject: unknown, field?: string): boolean
  relevantRuleFor?(action: string, subject: unknown): { reason?: string | undefined } | null | undefined
  on?(event: string, listener: () => void): () => void
}

export type CaslSessionOptions<User> = {
  user: User | null
  organization?: string
  token?: () => Promise<string | undefined>
  /** Wraps a row as CASL's `subject(type, row)`; by default the row gets a `__caslSubjectType__`. */
  subject?: (resource: string, row: unknown) => unknown
}

function caslSubject(resource: string, row: unknown) {
  if (row === undefined || row === null) return resource
  return isObject(row) ? { ...row, __caslSubjectType__: resource } : row
}

/**
 * A session over a CASL ability: `can(action, { resource, row })` asks `ability.can(action, subject(resource, row))`.
 * A rule's `because(...)` reason becomes the refusal's reason.
 */
export function fromCasl<User>(ability: CaslAbilityLike, options: CaslSessionOptions<User>): Session<User> {
  const subjectOf = options.subject ?? caslSubject
  return {
    user: options.user,
    organization: options.organization,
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
