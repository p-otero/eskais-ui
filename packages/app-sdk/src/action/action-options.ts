import type { ActionScope, AgentPolicy, Concurrency, Idempotency } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import type { Fields } from "../field/field.ts"
import type { FieldsCreate, FieldsForm } from "../field/field-types.ts"
import type { Locale, MessageRef, Text } from "../i18n/locale.ts"
import type { CanAnswer, CanContext, RegisteredIcon } from "../permissions/permissions.ts"
import type { AnyResource, Resource, ToneName } from "../resource/resource.ts"
import type { StandardSchema } from "../resource/schema.ts"
import type { Session } from "../session/session.ts"
import type { ActionRequest } from "./action-request.ts"
import type { ActionTarget } from "./action.ts"
import type { BulkBatchAnswer, BulkResult } from "./bulk.ts"
import type { Shortcut } from "../navigation/shortcut-keys.ts"
import type { ActionErrorReplies, AnyOutcomeReply, OutcomeReply } from "./action-outcome.ts"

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

type ConfirmRow<T, S> = [S] extends [typeof ActionScope.row] ? T : T | undefined

/**
 * A confirmation's text: a string, a message, or a function of the row it asks about and the locale. A row action's
 * gets its row; one that also runs on rows or none gets `undefined` there.
 */
export type ConfirmText<T, S = RunScope> =
  | string
  | MessageRef
  | { words(row: ConfirmRow<T, S>, locale: Locale): string | MessageRef }["words"]

export type ActionConfirmDef<T = unknown, S = RunScope> = {
  title?: ConfirmText<T, S>
  description?: ConfirmText<T, S>
  tone?: ToneName
  confirmLabel?: ConfirmText<T, S>
  /** The button that backs out: "Keep order". The catalog's `cancel` by default. */
  cancelLabel?: ConfirmText<T, S>
}

// Spec: the first gives the action its row type, the second lets one typed over a part of the rows take the resource.
// oxlint-disable-next-line typescript/no-explicit-any -- a resource of these rows, whatever its ids and filters
export type ActionResource<T> = Resource<T, any, any> | AnyResource

/** Spec: what `defineBulkAction` runs on, one row and a selection; `defineAction`'s `scope` can't say it. */
export type BulkScope = { readonly bulk: true }

/** Where an action runs: one row (`ActionScope.row`), none (`global`), or, for `defineBulkAction`, rows. */
export type RunScope = ActionScope | BulkScope

/** What `run` and `undo` get first: the row, the rows, or nothing for a global action. */
export type ActionTargetArgs<T, S> = [S] extends [typeof ActionScope.global]
  ? []
  : [S] extends [BulkScope]
    ? [rows: readonly T[]]
    : [row: T]

/**
 * What `can` gets: the person's permissions, and the row a row or bulk action is asked about, `undefined` where there's
 * none (⌘K, an agent's tool list, a select-all by query). Never the input: whether it's valid is the schema's and the
 * server's to say.
 */
export type ActionCanContext<T, S = typeof ActionScope.row> = CanContext &
  ([S] extends [typeof ActionScope.global] ? unknown : { readonly row: T | undefined })

/** Spec: `any` and `unknown` say nothing of the input, so they stay as they are. */
type IsFields<In> = unknown extends In ? false : [In] extends [never] ? false : [In] extends [Fields] ? true : false

/** `run`'s input: what a create of the `input`'s fields sends, where a field a rule can hide (`H`) may be left out. */
export type InputOf<In, H extends PropertyKey = never> = IsFields<In> extends true ? FieldsCreate<In, H, never> : In

/** What the form of an `input` holds: its fields' values, and the ones only in the form. */
export type FormOf<In, H extends PropertyKey = never> = IsFields<In> extends true ? FieldsForm<In, H, never> : In

/** The fields of an `input`; `unknown` without one. */
export type InputFields<In> = IsFields<In> extends true ? In : unknown

/** The row an action's form is about: its row, `undefined` for a global one, and for a bulk one on several. */
export type FormRow<T, S> = [S] extends [typeof ActionScope.global]
  ? undefined
  : [S] extends [typeof ActionScope.row]
    ? T
    : T | undefined

/** Rules over an action's whole form, or over the row it runs on; each answer by the field it shows beside. */
// Workaround: read off a method, as `BodyWriter`, so an action or a transition over one input fits where any is taken.
export type ActionCheck<Values, Row> = {
  check(input: Values, context: { readonly row: Row }): { readonly [K in keyof Values]?: Text | undefined } | undefined
}["check"]

/** Whether an action's form leaves a field out, for its values, its row and the session. */
export type ActionHidden<Values, Row> = {
  hidden(values: Partial<Values>, context: { readonly row: Row; readonly session: Session | undefined }): boolean
}["hidden"]

/** What an action's form opens with: values, or a function of its row and the session that returns them. */
export type FormDefaults<Values, Row> =
  | Partial<Values>
  | { defaults(row: Row, session: Session | undefined): Partial<Values> }["defaults"]

/** The keys of `hidden`, whose fields `run` can go without. */
export type Hiding<H extends PropertyKey> = { readonly hidden?: { readonly [K in H]?: unknown } }

/** What a `hidden` rule for a field that isn't in the form fails with. */
export type HidesNothing<Form, H extends PropertyKey> = {
  readonly [K in Exclude<H, keyof Form>]?: "hidden names no field of this form"
}

/** What an action asks before it runs: `In` is its `input`. */
export type ActionAsks<T, In, S = RunScope, H extends PropertyKey = never> = Hiding<H> & {
  /**
   * What it asks: field functions, a resource's own (`products.fields.stock`) or new ones. Its form, its check and
   * `run`'s input type come from them.
   */
  input?: In & Fields
  /**
   * The rules that read several fields or the row, asked on submit; each answer shows beside the field it names:
   * `({ amount }, { row }) => (amount > left(row) ? { amount: words.overLeft } : undefined)`.
   */
  check?: ActionCheck<FormOf<In, H>, FormRow<T, S>>
  /** Leaves a field out of the form as its values change: `{ reason: (values) => values.refund !== true }`. */
  hidden?: {
    readonly [K in keyof FormOf<In>]?: ActionHidden<FormOf<In>, FormRow<T, S>>
  } & HidesNothing<FormOf<In>, H>
  /** What its form opens with: values, or a function of the row it runs on: `(row) => ({ budget: row.budget })`. */
  defaults?: FormDefaults<FormOf<In>, FormRow<T, S>>
}

/** What every action declares, whatever it does: `T` is its rows (none for a global one), `S` its scope. */
export type ActionBase<T, I, R, E extends string | number = never, S = RunScope> = {
  id: string
  /**
   * Default `resources.<resource>.actions.<id>` in the locale, with the id past `<resource>.`. A function of the row
   * words it for each row; `labelFor(row)` reads it.
   */
  label?: ActionText<T>
  icon?: RegisteredIcon
  description?: Text
  /** `ActionScope.row` by default with a resource, `ActionScope.global` without one. Rows at once: `defineBulkAction`. */
  scope?: S
  /** The dialog a person's press opens first: `true` for the catalog's words. An agent then asks its person too. */
  confirm?: boolean | ActionConfirmDef<T, S>
  /**
   * Whether the person may run it, decided by the backend: `({ has }) => has(Permission.ordersExport)` for a
   * permission `GET /me` sent, `({ row }) => row?.can?.refund` for the row's own answer. `false` shows it off with the
   * catalog's `notAllowed`, `{ allowed: false, reason }` with that reason, and `Hidden` leaves it out. The server
   * decides again on every call: this only shapes the screen.
   */
  can?: (context: ActionCanContext<T, S>) => CanAnswer
  /** Every cached copy of the target rows shows it while `run` goes, and goes back if it fails. Needs a resource. */
  optimistic?: (row: T, input: I) => T
  undo?: (...args: [...ActionTargetArgs<T, S>, result: R, context: CallContext]) => Promise<void>
  /** Refreshed after it runs or is undone, besides its own resource: resources, or your own query keys. */
  invalidates?: readonly Invalidated[] | (() => readonly Invalidated[])
  /** Keys that run it where it shows: `"mod+shift+r"`. */
  shortcut?: Shortcut
  /** What a second run does while one is going: `block` refuses it, `switch` aborts the first, `queue` waits. */
  concurrency?: Concurrency
  /** Never retried by default. `Idempotency.key` sends one `idempotencyKey` per submit, the same on every retry. */
  idempotency?: Idempotency
  /**
   * What its done notice says, over the app's `feedback.success`: `"Refunded"`, `false` for none, or a function of the
   * result and `{ row, input, navigate, run }`. A message gets `{count}`.
   */
  success?: OutcomeReply<R, T, I, S>
  /**
   * What its failure says, over the app's `feedback.error`: one reply, or one per HTTP status (`409`) or backend code
   * (`overTotal`), each a `reason` of `run`'s result. An error with no key says the app's words for its code or reason,
   * then the backend's sentence, then the catalog's.
   */
  error?: ActionErrorReplies<E, T, I, S>
  /**
   * What an agent may do: `AgentPolicy.ask` waits for its person's yes, `AgentPolicy.never` keeps it out of the agent's
   * tools. With `confirm` it asks by default; with neither, an agent's step runs like a press.
   */
  agent?: AgentPolicy
}

/** A resource to refresh, or a query key of your own: `["revenue"]`. */
export type Invalidated = AnyResource | readonly unknown[]

/** Whether `entry` is a query key rather than a resource. */
export const isQueryKey = (entry: Invalidated): entry is readonly unknown[] => Array.isArray(entry)

/**
 * What an action does: a `run` of its own, which gets the row (the rows for a bulk one, nothing for a global one), the
 * input and the call's context; or the `request` its backend has an endpoint for, `{ path: "{id}/approve" }`, sent
 * through the resource's service with the headers, tenant, version, retries and errors of its other calls.
 */
export type ActionWork<T, I, R, S = RunScope> =
  | {
      run: (...args: [...ActionTargetArgs<T, S>, input: I, context: CallContext]) => Promise<R>
      request?: undefined
    }
  | {
      request: ActionRequest<T, I, R>
      run?: undefined
    }

/** An action's `defaults` as the package keeps them, whatever its input. */
export type ActionDefaults<T> =
  | Readonly<Record<string, unknown>>
  | { defaults(row: T | undefined, session: Session | undefined): Readonly<Record<string, unknown>> }["defaults"]

/** A function the app gave, called with what the action's scope says it takes. */
// Workaround: read off a method, as `ActionCheck`, so one of any arguments fits.
export type ScopedWork<R> = { work(...args: readonly unknown[]): R }["work"]

/** What `defineAction` takes: its declarations, and its `run` or `request`. */
export type ActionOptions<
  T,
  In,
  R,
  E extends string | number = never,
  S = RunScope,
  H extends PropertyKey = never,
> = ActionAsks<T, In, S, H> & ActionBase<T, InputOf<In, H>, R, E, S> & ActionWork<T, InputOf<In, H>, R, S>

/**
 * An action with a `run` of its own: one over a schema's rows or `defineAction<T>()`'s, which have no service to send
 * a `request` through.
 */
export type OwnRunOptions<
  T,
  In,
  R,
  E extends string | number = never,
  S = RunScope,
  H extends PropertyKey = never,
> = ActionAsks<T, In, S, H> &
  ActionBase<T, InputOf<In, H>, R, E, S> &
  Extract<ActionWork<T, InputOf<In, H>, R, S>, { request?: undefined }>

/** An action's `hidden` as the package keeps it, whatever its input and row. */
export type AnyActionHidden = Readonly<
  Record<
    string,
    | {
        hidden(values: unknown, context: { readonly row: unknown; readonly session: Session | undefined }): boolean
      }["hidden"]
    | undefined
  >
>

/** An action's `check` as the package keeps it, whatever its input and row. */
export type AnyActionCheck = {
  check(input: unknown, context: { readonly row: unknown }): Readonly<Record<string, Text | undefined>> | undefined
}["check"]

/**
 * An action as the package keeps it, whatever its scope: its options with its `resource`, and its `run` and
 * `undo` over the target the package hands it. App code reads `action.options` for what it declared.
 */
export type ActionSpec<T, I, R, E extends string | number = never> = Omit<
  ActionBase<T, I, R, E>,
  "can" | "undo" | "success" | "error"
> & {
  success?: AnyOutcomeReply | undefined
  error?: AnyOutcomeReply | { readonly [key: string]: AnyOutcomeReply } | undefined
  readonly resource?: ActionResource<T> | undefined
  /** What checks its input. */
  input?: StandardSchema<unknown, I> | undefined
  /** Its `input`, as it was given. */
  readonly inputFields?: Fields | undefined
  check?: AnyActionCheck | undefined
  hidden?: AnyActionHidden | undefined
  defaults?: ActionDefaults<T> | undefined
  can?: ((context: CanContext & { readonly row?: T | undefined }) => CanAnswer) | undefined
  /** Whether it runs on rows at once: `defineBulkAction`'s. */
  readonly bulk?: boolean | undefined
  undo?: ((target: ActionTarget<T>, result: R, context: CallContext) => Promise<void>) | undefined
  run: (target: ActionTarget<T>, input: I, context: CallContext) => Promise<R>
  request?: ActionRequest<T, I, R> | undefined
}

/**
 * It runs on one row and on a selection. Each row gets its own `each`, or its own `request` when its path names the
 * record (`{id}/close`); a `request` whose path doesn't (`bulk-close`) is sent once with every id, as `batch` sends every
 * row in one call, and answers which of them it didn't change.
 */
export type BulkActionOptions<T, In, E extends string | number = never, H extends PropertyKey = never> = ActionAsks<
  T,
  In,
  BulkScope,
  H
> &
  BulkWork<T, InputOf<In, H>, E>

/** What a bulk action does and says, for the input it runs with. */
export type BulkWork<T, I, E extends string | number = never> = Omit<
  ActionBase<T, I, BulkResult<T>, E, BulkScope>,
  "scope"
> & {
  /** How many rows run at once. Default 4. */
  parallel?: number
} & (
    | { each: (row: T, input: I, context: CallContext) => Promise<unknown>; request?: undefined; batch?: undefined }
    | { request: ActionRequest<T, I, unknown>; each?: undefined; batch?: undefined }
    | {
        /**
         * One call for every row, for a backend that settles each one inside one transaction. A thrown error fails
         * the whole run; a row in its answer's `failed` failed alone, with its reason; no answer means every row.
         */
        batch: (rows: readonly T[], input: I, context: CallContext) => Promise<BulkBatchAnswer<T> | void>
        each?: undefined
        request?: undefined
      }
  )

/** A bulk action with no resource to send a `request` through: `each` or `batch`. */
export type OwnBulkOptions<T, In, E extends string | number = never, H extends PropertyKey = never> = ActionAsks<
  T,
  In,
  BulkScope,
  H
> &
  Extract<BulkWork<T, InputOf<In, H>, E>, { request?: undefined }>
