import { assumeType } from "../core/assume.ts"
import { isRecord, isString } from "../core/guards.ts"
import { allowedDecision, deniedDecision, unknownDecision, type Decision } from "../core/decision.ts"
import { RefusalKind, SessionStatus } from "../core/constants.ts"
import { whoFailedEn, whoUnknownEn } from "../i18n/catalog-en-parts.ts"
import { ownText } from "../i18n/current-locale.ts"
import { warnInDevelopment, warnOnceInDevelopment } from "../core/development.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"

const english = { whoUnknown: whoUnknownEn, whoFailed: whoFailedEn }

/**
 * What an app tells the package about itself, by declaration merging:
 * `declare module "@eskais/app-sdk" { interface Register { permissions: typeof Permission; user: Me; icon: Icon } }`.
 * With `permissions`, `has` takes only their values, so a misspelt name fails to compile; with `user`, `can` gets it
 * typed; with `icon`, every `icon` takes that type: `ComponentType<SVGProps<SVGSVGElement>>`.
 */
export interface Register {}

/** A permission name the app declares: a value of its registered `permissions`, any string before it registers them. */
export type PermissionName = Register extends { permissions: infer Names }
  ? Names extends Readonly<Record<string, string>>
    ? Names[keyof Names]
    : string
  : string

/** What an `icon` takes, as the app registered it: `unknown` before it does. */
export type RegisteredIcon = Register extends { icon: infer Icon } ? Icon : unknown

/** The signed-in person as the app registered it: `unknown` before it does. */
export type RegisteredUser = Register extends { user: infer User } ? User : unknown

/** Whether the person holds `permission`, as the server's `GET /me` sent it. A name the app doesn't know is never held. */
export type Has = (permission: PermissionName) => boolean

/** What `can` gets on every check: the person's permissions as `has`, and the person. A row action gets its `row`. */
export type CanContext = { readonly has: Has; readonly user: RegisteredUser | null }

/** Leave the control out instead of showing it off: `can: ({ has }) => has(Permission.customersBlock) || Hidden`. */
export const Hidden: unique symbol = Symbol("Hidden")
export type Hidden = typeof Hidden

/** The backend's answer for one row and action, `row?.can?.refund`: `reason` is the sentence a disabled control shows. */
export type Capability = { readonly allowed: boolean; readonly reason?: Text | undefined }

/**
 * What `can` answers: `true` allows; `false` refuses with the catalog's `notAllowed` sentence; a `Capability` refuses
 * with its `reason` when `allowed` is false; `Hidden` leaves the control out. `undefined`, a row the backend sent
 * without its answer (`row?.can?.refund`), allows: the backend decides on the call.
 */
export type CanAnswer = boolean | Capability | Hidden | undefined

/**
 * A field's or a column's `can`: `true` shows it and `Hidden` leaves it out, so what it holds never shows by mistake.
 * Someone who sees it and can't change it is the definition's `locked`, or `readOnly: true`.
 */
// Spec: the answer is written out, not aliased, so the compiler's message for a plain boolean prints the fix.
export type FieldCan = (
  context: CanContext,
) => true | Hidden | "A field's can answers true or Hidden: write has(…) || Hidden"

export const isHidden = (answer: unknown): answer is Hidden => answer === Hidden

/** `answer` as a decision, `notAllowed` wording a bare `false`; `rule` says what answered. */
export function canDecision(
  answer: CanAnswer | undefined,
  {
    notAllowed,
    locale,
    rule,
    hidden,
  }: { notAllowed: string; locale?: Locale | undefined; rule?: string; hidden: string },
): Decision {
  if (answer === undefined || answer === true) return allowedDecision()
  if (answer === Hidden) return deniedDecision(hidden, { code: RefusalKind.unavailable, rule })
  if (answer === false) return deniedDecision(notAllowed, { rule })
  if (answer.allowed) return allowedDecision()
  const reason = resolveText(answer.reason, locale)
  return deniedDecision(reason === undefined || reason === "" ? notAllowed : reason, { rule })
}

/** `unknown` while who's signed in loads or failed to (`session.status`); `undefined` once it's known. */
export function withheldDecision(
  session: { readonly status?: SessionStatus | undefined } | null | undefined,
  locale?: Locale,
): Decision | undefined {
  if (session?.status === SessionStatus.loading)
    return unknownDecision(ownText(english, "whoUnknown", undefined, locale))
  if (session?.status === SessionStatus.failed) return unknownDecision(ownText(english, "whoFailed", undefined, locale))
  return undefined
}

/**
 * A field's `can` as the list, the forms and the files ask it. Only `true` shows the field: `false`, nothing, a reason
 * or a throw hides it.
 */
export function shownBy(can: (context: CanContext) => unknown): (context: CanContext) => boolean {
  return (context) => {
    try {
      return can(context) === true
    } catch (error) {
      warnOnceInDevelopment(`A field's can threw, so the field is hidden: ${String(error)}`)
      return false
    }
  }
}

/** Whether `session`'s person sees what `can` guards: no one while who's signed in loads or failed to. */
export function showsTo(
  can: ((context: CanContext) => unknown) | undefined,
  session: (Parameters<typeof canContextOf>[0] & Parameters<typeof withheldDecision>[0]) | undefined,
): boolean {
  if (can === undefined) return true
  return withheldDecision(session) === undefined && shownBy(can)(canContextOf(session))
}

/** The permission names `user` holds: its `permissions` list, as `GET /me` sends it. */
export function heldBy(user: unknown): ReadonlySet<string> {
  if (!isRecord(user) || !Array.isArray(user.permissions)) return new Set()
  const names: readonly unknown[] = user.permissions
  return new Set(names.filter(isString))
}

/**
 * `has` over the names `user` holds. Given the app's `declared` names, one it doesn't declare is never held, whatever
 * the server sends, and asking for one warns in development: a misspelt name the app didn't register to type.
 */
export function hasFor(user: unknown, declared?: Readonly<Record<string, string>>): Has {
  const held = heldBy(user)
  const known = declared === undefined ? undefined : new Set(Object.values(declared))
  if (known === undefined || known.size === 0) return (permission) => held.has(permission)
  return (permission) => {
    if (known.has(permission)) return held.has(permission)
    if (!undeclaredSaid.has(permission)) warnUndeclared(permission)
    return false
  }
}

const undeclaredSaid = new Set<string>()

function warnUndeclared(permission: string) {
  undeclaredSaid.add(permission)
  warnInDevelopment(
    `"${permission}" isn't one of the app's permissions, so nobody holds it: defineApp({ permissions }).`,
  )
}

/** What `can` gets for `session`: its `has` and person, or nothing held without one. */
export function canContextOf(session: { readonly has: Has; readonly user: unknown } | null | undefined): CanContext {
  // Workaround: the session's user is the one the app registered (`Register`), which the package can't see.
  const user = assumeType<RegisteredUser | null>(session?.user ?? null)
  return { has: session?.has ?? hasFor(undefined), user }
}
