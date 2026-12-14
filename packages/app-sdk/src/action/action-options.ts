import type { Capability } from "../capability/capability.ts"
import type { ActionScope, Concurrency, Feedback, Idempotency } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import type { ServiceError } from "../core/errors.ts"
import type { Refusal } from "../core/refusal.ts"
import type { Locale, MessageRef, Text, TextRefusal } from "../i18n/locale.ts"
import type { RegisteredOperation } from "../permissions/permissions.ts"
import type { AnyResource, Resource, ToneName } from "../resource/resource.ts"
import type { StandardSchema } from "../resource/schema.ts"
import type { Session } from "../session/session.ts"
import type { ActionFields } from "./action-fields.ts"
import type { ActionPreview } from "./action-preview.ts"
import type { ActionRequest } from "./action-request.ts"
import type { ActionTarget } from "./action.ts"
import type { BulkResult } from "./bulk.ts"

export type ActionConfirm = {
  title?: string
  description?: string
  tone?: ToneName
  confirmLabel?: string
  cancelLabel?: string
}

/**
 * A string, a message, or a function of the row it's shown for (and the locale it's worded in) that returns one:
 * `(row) => (row?.active ? msg("…deactivate") : msg("…activate"))`. A target with no row (a bulk or global one) calls
 * it with `undefined`.
 */
export type ActionText<T> = string | MessageRef | ((row: T | undefined, locale: Locale) => string | MessageRef)

export type ActionConfirmDef<T = unknown> = {
  title?: ActionText<T>
  description?: ActionText<T>
  tone?: ToneName
  confirmLabel?: ActionText<T>
  /** The button that backs out: "Keep order". The catalog's `cancel` by default. */
  cancelLabel?: ActionText<T>
}

/**
 * A message gets `{ count }`; `false` shows no toast. A function may return a message, `msg(key, values)`, to word a
 * result in the reader's language; it gets `{ count }` too.
 */
export type ActionMessage<Value extends unknown[]> =
  | string
  | MessageRef
  | ((...values: Value) => string | MessageRef)
  | false

// Spec: the first gives the action its row type, the second lets one typed over a part of the rows take the resource.
// oxlint-disable-next-line typescript/no-explicit-any -- a resource of these rows, whatever its ids and filters
type ActionResource<T> = Resource<T, any, any> | AnyResource

/** What every action declares, whatever it does. */
export type ActionBase<T, I, R> = {
  id: string
  /**
   * Default `resources.<resource>.actions.<id>` in the locale, with the id past `<resource>.`. A function of the row
   * words it for each row; `labelFor(row)` reads it.
   */
  label?: ActionText<T>
  icon?: unknown
  description?: Text
  resource?: ActionResource<T>
  /** `ActionScope.row` by default when there's a `resource`, `ActionScope.global` otherwise. */
  scope?: ActionScope | readonly ActionScope[]
  input?: StandardSchema<unknown, I>
  /** Its input's fields as the form shows them, by path, over what the schema says: options, a masked input. */
  fields?: ActionFields<T>
  /** What its form opens with: values, or a function of the row it runs on: `(row) => ({ budget: row?.budget })`. */
  defaults?: ActionDefaults<T>
  confirm?: boolean | ActionConfirmDef<T>
  /**
   * A refusal's reason may be a message, worded in the `DataLayer`'s locale. `session` is the signed-in person's, so a
   * rule can name the record's owner: `(row, session) => (isRecord(session?.user) && session.user.id === row?.authorId)`.
   */
  can?: (row: T | undefined, session: Session | undefined) => boolean | Refusal | TextRefusal
  /**
   * Whether it applies to the row at all: where it's false the action isn't shown (menus, buttons), and an agent's call
   * on that row is refused with the catalog's `actionNotOffered`. `can` instead shows it off, with its reason. A global
   * action is asked with `undefined`.
   */
  visible?: (row: T | undefined, session: Session | undefined) => boolean
  /** Asked of the session instead of the action's id; `false` asks the session nothing and leaves it to `can`. */
  requires?: RegisteredOperation | false
  /** Asked of each row after the permission; the first refusal's reason turns it off and refuses an agent's call. */
  capabilities?: readonly Capability<T>[]
  /**
   * What `run` would change, without changing it: the records it touches and their fields, and a sentence. The
   * confirmation shows it, an agent can ask for it, and an approval keeps it for the person who decides.
   */
  preview?: (target: ActionTarget<T>, input: I, context: CallContext) => Promise<ActionPreview>
  /** Every cached copy of the target rows shows it while `run` goes, and goes back if it fails. Needs a `resource`. */
  optimistic?: (row: T, input: I) => T
  undo?: (target: ActionTarget<T>, result: R, context: CallContext) => Promise<void>
  /** Refreshed after it runs or is undone, besides its own resource. */
  invalidates?: readonly AnyResource[] | (() => readonly AnyResource[])
  success?: ActionMessage<[result: R, count: number]>
  failure?: ActionMessage<[error: ServiceError]>
  shortcut?: string
  /** What a second run does while one is going: `block` refuses it, `switch` aborts the first, `queue` waits. */
  concurrency?: Concurrency
  /** Never retried by default. `Idempotency.key` sends one `idempotencyKey` per submit, the same on every retry. */
  idempotency?: Idempotency
  /** Over the `defineErrors` defaults. */
  feedback?: { success?: Feedback; error?: Feedback }
}

/**
 * What an action does: a `run` of its own, or the `request` its backend has an endpoint for, `{ path: "{id}/approve" }`,
 * sent through the `resource`'s service with the headers, tenant, version, retries and errors of its other calls.
 */
export type ActionWork<T, I, R> =
  | { run: (target: ActionTarget<T>, input: I, context: CallContext) => Promise<R>; request?: undefined }
  | {
      request: ActionRequest<T, I, R>
      run?: undefined
    }

/** Values by the input's field, or a function of the row (`undefined` without one) and the session that returns them. */
export type ActionDefaults<T> =
  | Readonly<Record<string, unknown>>
  | ((row: T | undefined, session: Session | undefined) => Readonly<Record<string, unknown>>)

export type ActionOptions<T, I, R> = ActionBase<T, I, R> & ActionWork<T, I, R>

/** Each row gets its own `each`, or its own `request`. */
export type BulkActionOptions<T, I> = ActionBase<T, I, BulkResult<T>> & {
  /** How many rows run at once. Default 4. */
  parallel?: number
} & (
    | { each: (row: T, input: I, context: CallContext) => Promise<unknown>; request?: undefined }
    | { request: ActionRequest<T, I, unknown>; each?: undefined }
  )
