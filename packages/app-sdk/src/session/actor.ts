import { ResourceAction } from "../core/constants.ts"
import { isRecord, isString, isText } from "../core/guards.ts"
import { refuse, type Refusal } from "../core/refusal.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import { userScope } from "./scope.ts"
import type { PermissionSubject, Session } from "./session.ts"

/** Who did something: a person signed in, or an agent acting for one. */
export const ActorKind = { person: "person", agent: "agent" } as const
export type ActorKind = (typeof ActorKind)[keyof typeof ActorKind]

export type Actor = { readonly kind: ActorKind; readonly id: string; readonly name?: string | undefined }

/** An agent that acts for the session's user: an assistant, an automation. */
export type AgentIdentity = {
  readonly id: string
  /** As refusals and the audit log name it; the id without one. */
  readonly name?: string | undefined
}

/** `readOnly`: the agent reads (`list`, `get`, `history`, `export`) and nothing else. */
export const AgentAccess = { readOnly: "read-only" } as const
export type AgentAccess = (typeof AgentAccess)[keyof typeof AgentAccess]

/**
 * What an agent may do of what its person may: reading only, the uses and action ids in `allow`, or both (it reads,
 * and runs what `allow` names). An empty grant leaves the person's permissions as they are.
 */
export type AgentGrant = { readonly readOnly?: boolean | undefined; readonly allow?: readonly string[] | undefined }

/** `AgentAccess.readOnly`, the uses and action ids it may run (`["list", "get", "orders.refund"]`), or a grant. */
export type AgentPermissions = AgentAccess | readonly string[] | AgentGrant

export type ActAsOptions = {
  /** Intersected with the person's: the agent never gets more. Default: the person's, unattenuated. */
  permissions?: AgentPermissions | undefined
  /** The refusals' language. Default the app's. */
  locale?: Locale | undefined
}

const readUses = new Set<string>([
  ResourceAction.list,
  ResourceAction.get,
  ResourceAction.history,
  ResourceAction.export,
])

const isUseList = (value: AgentPermissions): value is readonly string[] => Array.isArray(value)

function grantOf(permissions: AgentPermissions | undefined): AgentGrant {
  if (permissions === undefined) return {}
  if (isString(permissions)) return { readOnly: true }
  if (isUseList(permissions)) return { allow: permissions }
  return permissions
}

const nameFields = ["name", "displayName", "email"] as const

function nameOf(user: unknown): string | undefined {
  if (!isRecord(user)) return undefined
  for (const field of nameFields) {
    const value = user[field]
    if (isText(value)) return value
  }
  return undefined
}

/** What `actorsOf` reads: a session, or its user and actors. */
export type ActorSource = { readonly user?: unknown; readonly actors?: readonly Actor[] | undefined }

/** Who acts, first, then whom each acts for: `[agent, person]` after `actAs`, `[person]` for a person's session. */
export function actorsOf(session: ActorSource | undefined): readonly Actor[] {
  if (session?.actors !== undefined) return session.actors
  const id = userScope(session)
  if (id === null) return []
  const name = nameOf(session?.user)
  return [{ kind: ActorKind.person, id, ...(name === undefined ? {} : { name }) }]
}

/** Whether an agent acts in the session, for an approval rule or a log. */
export function actsAsAgent(session: ActorSource | undefined): boolean {
  return actorsOf(session)[0]?.kind === ActorKind.agent
}

export function actorName(actor: Actor): string {
  return actor.name ?? actor.id
}

/** How a chain reads in a log line or an approval: "Assistant for Ana Ruiz". */
export function actorsName(actors: readonly Actor[], locale?: Locale): string {
  const [first, ...rest] = actors
  if (first === undefined) return packageText("governance.someone", undefined, locale)
  return rest.reduce(
    (line, actor) => packageText("governance.onBehalf", { agent: line, person: actorName(actor) }, locale),
    actorName(first),
  )
}

/** Why the agent's grant refuses `use`, or `true`: the attenuation alone, after the person's own permissions. */
export function attenuationAllows(
  grant: AgentGrant,
  use: string,
  agent: string,
  locale: Locale | undefined,
): true | Refusal {
  if (grant.allow?.includes(use) === true) return true
  if (grant.readOnly === true && readUses.has(use)) return true
  if (grant.readOnly === true) return refuse(packageText("governance.readOnlyAgent", { agent }, locale))
  if (grant.allow !== undefined) return refuse(packageText("governance.notGranted", { agent, use }, locale))
  return true
}

/**
 * Only what the session's agent was granted: `true` for a person's session or a use the grant names. For a check
 * that doesn't ask the session (`requires: false`), which the attenuation still limits.
 */
export function agentAllows(session: Session | undefined, use: string): true | Refusal {
  const attenuation = session?.attenuation
  if (attenuation === undefined) return true
  return attenuation(use)
}

/**
 * `session` as `agent` acting for its user: every `can` asks the person's permissions first, then the agent's grant,
 * so the agent never gets more than the person. A refusal from the grant names the agent and the attenuation. Its
 * `actors` hold the chain, agent first, for the audit log and approval rules; acting again (an agent that hands work
 * to another) adds to it and narrows it further.
 */
export function actAs<User>(session: Session<User>, agent: AgentIdentity, options: ActAsOptions = {}): Session<User> {
  const grant = grantOf(options.permissions)
  const name = agent.name ?? agent.id
  const actor: Actor = {
    kind: ActorKind.agent,
    id: agent.id,
    ...(agent.name === undefined ? {} : { name: agent.name }),
  }
  const actors = [actor, ...actorsOf(session)]
  const outer = session.attenuation
  const attenuation = (use: string): true | Refusal => {
    const before = outer?.(use) ?? true
    if (before !== true) return before
    return attenuationAllows(grant, use, name, options.locale)
  }
  const can = (use: string, subject?: PermissionSubject): boolean | Refusal => {
    const own = session.can(use, subject)
    if (own !== true) return own
    return attenuationAllows(grant, use, name, options.locale)
  }
  const acting: Session<User> = {
    user: session.user,
    tenant: session.tenant,
    organization: session.organization,
    actors,
    attenuation,
    can,
    ...(session.token === undefined ? {} : { token: () => session.token?.() ?? Promise.resolve(undefined) }),
    ...(session.subscribe === undefined
      ? {}
      : { subscribe: (listener: () => void) => session.subscribe?.(listener) ?? (() => {}) }),
  }
  acting.actAs = (next, nextOptions) => actAs(acting, next, nextOptions)
  return acting
}
