import { firstRefusal, toAllowed, type Allowed, type Refusal } from "../core/refusal.ts"
import { refusalIn, resolveText, type Locale, type Text, type TextRefusal } from "../i18n/locale.ts"
import { allows, type PermissionTarget, type RegisteredOperation } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"

/** A refusal's reason may be a message; `false` refuses with the capability's `reason`. */
export type CapabilityRule<S> = (subject: S, session: Session | undefined) => boolean | Refusal | TextRefusal

type CapabilityCommon = {
  id: string
  /** For the tooltip and the agent's refusal, when `can` answers `false`. */
  reason: Text
}

type CapabilityRuled<S> = CapabilityCommon & {
  can: CapabilityRule<S>
  /** Asked of the session first; its refusal wins over the capability's. */
  requires?: RegisteredOperation
}

type CapabilityLegacy<S> = CapabilityCommon & {
  can?: undefined
  /** @deprecated Use `can`. */
  requires: CapabilityRule<S>
  /** @deprecated Use `requires`. */
  permission?: RegisteredOperation
}

export type CapabilityOptions<S> = CapabilityRuled<S> | CapabilityLegacy<S>

export type CapabilityCheckOptions = {
  session?: Session | undefined
  target?: PermissionTarget | undefined
  /** Default the app's language. */
  locale?: Locale | undefined
  /** The refusal text when the session gives none. */
  notAllowed?: string | undefined
}

export type CapabilityState = {
  allowed: Allowed
  /** @deprecated Read `allowed === true`. */
  enabled: boolean
  reason: string | undefined
}

export type Capability<S> = {
  readonly id: string
  readonly options: CapabilityOptions<S>
  /** Asks `requires` first: `true`, or the first refusal. */
  check(subject: S, options?: CapabilityCheckOptions): Allowed
  state(subject: S, options?: CapabilityCheckOptions): CapabilityState
}

// oxlint-disable-next-line typescript/no-explicit-any -- an action's capabilities each name their own subject
export type AnyCapability = Capability<any>

export function capabilityState(answer: Allowed): CapabilityState {
  return answer === true
    ? { allowed: true, enabled: true, reason: undefined }
    : { allowed: answer, enabled: false, reason: answer.reason }
}

/** `defineAction`'s `capabilities` turn the action off with the reason, and an agent's call refuses with it. */
export function defineCapability<S = void>(options: CapabilityOptions<S>): Capability<S> {
  const rule = options.can ?? options.requires
  const operation = options.can ? options.requires : options.permission
  function check(subject: S, given: CapabilityCheckOptions = {}): Allowed {
    const permitted = allows(given.session, operation, given.target, given.notAllowed)
    if (permitted !== true) return permitted
    return toAllowed(refusalIn(rule(subject, given.session), given.locale), resolveText(options.reason, given.locale))
  }
  return { id: options.id, options, check, state: (subject, given) => capabilityState(check(subject, given)) }
}

/** The first refusal of the capabilities about the rows, or about nothing for an action without rows. */
export function capabilitiesAllow(
  capabilities: readonly AnyCapability[] | undefined,
  subjects: readonly unknown[],
  locale: Locale | undefined,
  session?: Session,
): Allowed {
  if (!capabilities || capabilities.length === 0) return true
  return firstRefusal(
    ...subjects.flatMap((subject) => capabilities.map((capability) => capability.check(subject, { locale, session }))),
  )
}
