import { refuse, firstRefusal, type Allowed } from "../core/refusal.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import { allows, type PermissionTarget, type RegisteredOperation } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"

export type CapabilityOptions<S> = {
  id: string
  /** Whether the entity or the app's state lets the feature run: `(doctor) => doctor.registration.verified`. */
  requires: (subject: S) => boolean
  /** Why it can't, for the tooltip and the agent: a message of the catalog (`msg("prescriptions.unverified")`). */
  reason: Text
  /** The operation `definePermissions` must allow first: its refusal wins over the capability's. */
  permission?: RegisteredOperation
}

export type CapabilityCheckOptions = {
  session?: Session | undefined
  /** What `permission` is asked about. */
  target?: PermissionTarget | undefined
  locale?: Locale | undefined
  /** The session's refusal text when it gives none: the catalog's `notAllowed`. */
  notAllowed?: string | undefined
}

/** For a button and its tooltip: whether it's on, and why not. */
export type CapabilityState = { enabled: boolean; reason: string | undefined }

export type Capability<S> = {
  readonly id: string
  readonly options: CapabilityOptions<S>
  /** Permission first, then the capability: `true`, or the first refusal with its reason. */
  check(subject: S, options?: CapabilityCheckOptions): Allowed
  state(subject: S, options?: CapabilityCheckOptions): CapabilityState
}

// oxlint-disable-next-line typescript/no-explicit-any -- an action's capabilities each name their own subject
export type AnyCapability = Capability<any>

export function capabilityState(answer: Allowed): CapabilityState {
  return answer === true ? { enabled: true, reason: undefined } : { enabled: false, reason: answer.reason }
}

/**
 * Gates a feature by an entity's or the app's state rather than by role: "the prescription can't be sent until the
 * doctor's registration is verified". It composes with `definePermissions` (`permission`, asked first) and with
 * `defineAction`'s `capabilities`, which turn the action off with the reason and make an agent's call refuse with it.
 */
export function defineCapability<S = void>(options: CapabilityOptions<S>): Capability<S> {
  function check(subject: S, given: CapabilityCheckOptions = {}): Allowed {
    const permitted = allows(given.session, options.permission, given.target, given.notAllowed)
    if (permitted !== true) return permitted
    if (options.requires(subject)) return true
    return refuse(resolveText(options.reason, given.locale))
  }
  return { id: options.id, options, check, state: (subject, given) => capabilityState(check(subject, given)) }
}

/** The capabilities' answers about the rows (or, for an action with no rows, about nothing): the first refusal. */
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
