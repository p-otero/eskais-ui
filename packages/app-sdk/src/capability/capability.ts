import { refuse, firstRefusal, type Allowed } from "../core/refusal.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import { allows, type PermissionTarget, type RegisteredOperation } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"

export type CapabilityOptions<S> = {
  id: string
  requires: (subject: S) => boolean
  /** For the tooltip and the agent's refusal. */
  reason: Text
  /** Asked first; its refusal wins over the capability's. */
  permission?: RegisteredOperation
}

export type CapabilityCheckOptions = {
  session?: Session | undefined
  target?: PermissionTarget | undefined
  /** Default the app's language. */
  locale?: Locale | undefined
  /** The refusal text when the session gives none. */
  notAllowed?: string | undefined
}

export type CapabilityState = { enabled: boolean; reason: string | undefined }

export type Capability<S> = {
  readonly id: string
  readonly options: CapabilityOptions<S>
  /** Asks `permission` first: `true`, or the first refusal. */
  check(subject: S, options?: CapabilityCheckOptions): Allowed
  state(subject: S, options?: CapabilityCheckOptions): CapabilityState
}

// oxlint-disable-next-line typescript/no-explicit-any -- an action's capabilities each name their own subject
export type AnyCapability = Capability<any>

export function capabilityState(answer: Allowed): CapabilityState {
  return answer === true ? { enabled: true, reason: undefined } : { enabled: false, reason: answer.reason }
}

/** `defineAction`'s `capabilities` turn the action off with the reason, and an agent's call refuses with it. */
export function defineCapability<S = void>(options: CapabilityOptions<S>): Capability<S> {
  function check(subject: S, given: CapabilityCheckOptions = {}): Allowed {
    const permitted = allows(given.session, options.permission, given.target, given.notAllowed)
    if (permitted !== true) return permitted
    if (options.requires(subject)) return true
    return refuse(resolveText(options.reason, given.locale))
  }
  return { id: options.id, options, check, state: (subject, given) => capabilityState(check(subject, given)) }
}

/** The first refusal of the capabilities about the rows, or about nothing for an action without rows. */
export function capabilitiesAllow(
  capabilities: readonly AnyCapability[] | undefined,
  subjects: readonly unknown[],
  locale: Locale | undefined,
): Allowed {
  if (!capabilities || capabilities.length === 0) return true
  return firstRefusal(
    ...subjects.flatMap((subject) => capabilities.map((capability) => capability.check(subject, { locale }))),
  )
}
