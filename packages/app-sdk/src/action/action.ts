import { assumeType } from "../core/assume.ts"
import {
  ActionScope,
  ActionTargetKind,
  Concurrency,
  Feedback,
  Idempotency,
  Operation,
  ServiceErrorKind,
} from "../core/constants.ts"
import { checkContext, type CallContext, type CheckContext, type RunOptions } from "../core/contracts.ts"
import { ServiceFailure, serviceError, type ServiceError } from "../core/errors.ts"
import { classifyError } from "../errors/define-errors.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import { mapLimited, type BulkFailure, type BulkResult } from "./bulk.ts"
import { capabilitiesAllow, type Capability } from "../capability/capability.ts"
import { confirmIn, textOf, textWith } from "./action-text.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { firstRefusal, toAllowed, unavailableError, type Allowed, type Refusal } from "../core/refusal.ts"
import type { AnyResource, ToneName } from "../resource/resource.ts"
import { isValidationFailure, issuePath, validate, type StandardSchema } from "../resource/schema.ts"
import type { RegisteredOperation } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import {
  lookup,
  refusalIn,
  resolveText,
  type Locale,
  type MessageRef,
  type Text,
  type TextRefusal,
} from "../i18n/locale.ts"
import { followAppLocale, packageText, perLocale } from "../i18n/app-locale.ts"
import type { ActionFields } from "./action-fields.ts"

export type { ActionPreview, PreviewRecord } from "./action-preview.ts"
import type { ActionPreview } from "./action-preview.ts"
import { agentAllows } from "../session/actor.ts"

export type ActionTarget<T> =
  | { kind: typeof ActionTargetKind.none }
  | { kind: typeof ActionTargetKind.row; row: T }
  | { kind: typeof ActionTargetKind.rows; rows: readonly T[] }
  | {
      kind: typeof ActionTargetKind.query
      filter: unknown
      search?: string | undefined
      except: readonly unknown[]
      /** How many rows match, when the list knows: a confirmation or success message gets it as `{count}`. */
      count?: number | undefined
    }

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
 * it with `undefined`. A `Text` function, `(t, locale) => t("…")`, still runs as before.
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

export type ActionOptions<T, I, R> = {
  id: string
  /**
   * Default `resources.<resource>.actions.<id>` in the locale, with the id past `<resource>.`. A function of the row
   * words it for each row; `labelFor(row)` reads it.
   */
  label?: ActionText<T>
  icon?: unknown
  description?: Text
  resource?: AnyResource
  /** `ActionScope.row` by default when there's a `resource`, `ActionScope.global` otherwise. */
  scope?: ActionScope | readonly ActionScope[]
  input?: StandardSchema<unknown, I>
  /** Its input's fields as the form shows them, by path, over what the schema says: options, a masked input. */
  fields?: ActionFields<T>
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
  run: (target: ActionTarget<T>, input: I, context: CallContext) => Promise<R>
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

export type BulkActionOptions<T, I> = Omit<ActionOptions<T, I, BulkResult<T>>, "run"> & {
  each: (row: T, input: I, context: CallContext) => Promise<unknown>
  /** How many rows run at once. Default 4. */
  parallel?: number
}

// oxlint-disable-next-line typescript/no-explicit-any -- a list of actions mixes row, input and result types; each runs with its own
export type AnyAction = Action<any, any, any>

/**
 * `notAllowed` words a refusal of `check` when the session gives none. `approved` runs it without asking the session:
 * a person approved the call after the requester's check passed. */
export type ActionRunOptions = RunOptions & { notAllowed?: string | undefined; approved?: boolean | undefined }

export type Action<T = unknown, I = void, R = unknown> = {
  readonly id: string
  readonly options: ActionOptions<T, I, R>
  /** `labelFor(undefined)`. */
  readonly label: string
  /** The label for `row`: `label` as a function of the row, else the same for every row. */
  labelFor(row: T | undefined): string
  readonly description: string | undefined
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Action<T, I, R>
  /** Its resource and `invalidates`. */
  refreshes(): readonly AnyResource[]
  successText(result: R, count: number): string | undefined
  failureText(error: ServiceError): string | undefined
  readonly scopes: readonly ActionScope[]
  readonly destructive: boolean
  readonly confirm: ActionConfirm | undefined
  /** `confirm` worded for this target: a message in it gets `{ count }`, as `success` does ("Close 3 tickets?"). */
  confirmFor(target: ActionTarget<T>): ActionConfirm | undefined
  /** @deprecated Pass `{ session, notAllowed }`. */
  check(target: ActionTarget<T>, session: Session | undefined, notAllowed?: string): Allowed
  check(target: ActionTarget<T>, context?: CheckContext): Allowed
  /**
   * Whether `visible` shows it for the target: for one of its rows at least, with `undefined` for no target, and always
   * for a query, whose rows aren't read. `check` refuses a row it isn't shown for.
   */
  visibleFor(target: ActionTarget<T>, context?: CheckContext): boolean
  parseInput(input: unknown): Promise<I>
  /** Given a `session`, runs `check` first and rejects a refusal with the tagged `AppActionRefusedError`. */
  execute(target: ActionTarget<T>, input: I, options?: ActionRunOptions): Promise<R>
  /** Whether it declares a `preview`. */
  readonly previews: boolean
  /**
   * What it would do, checked like `execute`; rejects with an `AppActionRefusedError` when it declares no `preview`.
   */
  preview(target: ActionTarget<T>, input: I, options?: ActionRunOptions): Promise<ActionPreview>
  running(): boolean
  countOf(target: ActionTarget<T>): number | undefined
  rowsOf(target: ActionTarget<T>): readonly T[]
}

function scopesOf(
  scope: ActionScope | readonly ActionScope[] | undefined,
  hasResource: boolean,
): readonly ActionScope[] {
  if (scope === undefined) return [hasResource ? ActionScope.row : ActionScope.global]
  return isString(scope) ? [scope] : scope
}

function linked(signal: AbortSignal | undefined, own: AbortController) {
  if (!signal) return own.signal
  return AbortSignal.any([signal, own.signal])
}

function shortId(id: string, resource: string | undefined) {
  return resource !== undefined && id.startsWith(`${resource}.`) ? id.slice(resource.length + 1) : id
}

type Runner<T, I, R> = (target: ActionTarget<T>, input: I, run: ActionRunOptions, signal: AbortSignal) => Promise<R>

function targetRow<T>(target: ActionTarget<T>): T | undefined {
  return target.kind === ActionTargetKind.row ? target.row : undefined
}

function targetRows<T>(target: ActionTarget<T>): readonly T[] {
  if (target.kind === ActionTargetKind.row) return [target.row]
  if (target.kind === ActionTargetKind.rows) return target.rows
  return []
}

function invoke<Value>(
  call: (context: CallContext) => Promise<Value>,
  run: ActionRunOptions,
  signal: AbortSignal,
  idempotency: Idempotency | undefined,
  key: string | undefined,
): Promise<Value> {
  if (run.errors)
    return run.errors.run(call, {
      operation: Operation.mutation,
      signal,
      session: run.session,
      idempotency,
      idempotencyKey: key,
    })
  return call({ signal, session: run.session, ...(key === undefined ? {} : { idempotencyKey: key }) })
}

const submitKey = (run: ActionRunOptions, idempotency: Idempotency | undefined) =>
  run.idempotencyKey ?? (idempotency === Idempotency.key ? idempotencyKey() : undefined)

function runOnce<T, I, R>(options: ActionOptions<T, I, R>): Runner<T, I, R> {
  return (target, input, run, signal) =>
    invoke(
      (context) => options.run(target, input, context),
      run,
      signal,
      options.idempotency,
      submitKey(run, options.idempotency),
    )
}

function runEach<T, I>(options: BulkActionOptions<T, I>): Runner<T, I, BulkResult<T>> {
  const { resource, idempotency } = options
  const rowKey = (row: T, index: number) => (resource ? resource.idKey(resource.idOf(row)) : String(index))
  return async (target, input, run, signal) => {
    if (target.kind === ActionTargetKind.query)
      throw new ServiceFailure(serviceError(ServiceErrorKind.validation, `${options.id} runs on listed rows only.`))
    const key = submitKey(run, idempotency)
    const outcomes = await mapLimited(targetRows(target), options.parallel ?? 4, async (row, index) => {
      try {
        const rowKeyed = key === undefined ? undefined : `${key}:${rowKey(row, index)}`
        await invoke((context) => options.each(row, input, context), run, signal, idempotency, rowKeyed)
        return { row }
      } catch (error) {
        if (signal.aborted) throw error
        return { row, error: classifyError(error, run.errors) }
      }
    })
    const failed = outcomes.filter((outcome): outcome is BulkFailure<T> => outcome.error !== undefined)
    const succeeded = outcomes.filter((outcome) => outcome.error === undefined).map((outcome) => outcome.row)
    return { succeeded, failed, ...(key === undefined ? {} : { idempotencyKey: key }) }
  }
}

export function defineAction<T = unknown, I = void, R = unknown>(options: ActionOptions<T, I, R>): Action<T, I, R> {
  return createAction(options, runOnce(options))
}

/** Resolves with the rows it changed and the ones it didn't, with their reasons, instead of rejecting whole. */
export function defineBulkAction<T = unknown, I = void>(options: BulkActionOptions<T, I>): Action<T, I, BulkResult<T>> {
  const { each: _each, parallel: _parallel, ...rest } = options
  const unused = () => Promise.reject(new TypeError(`${options.id} runs row by row.`))
  return createAction<T, I, BulkResult<T>>(
    { scope: [ActionScope.row, ActionScope.bulk], ...rest, run: unused },
    runEach(options),
  )
}

function createAction<T, I, R>(options: ActionOptions<T, I, R>, runner: Runner<T, I, R>): Action<T, I, R> {
  const scopes = scopesOf(options.scope, options.resource !== undefined)
  const declared = options.confirm === true ? {} : options.confirm === false ? undefined : options.confirm
  const resourceKey = options.resource?.key
  const concurrency = options.concurrency ?? Concurrency.block
  let inFlight: { controller: AbortController; done: Promise<unknown> } | undefined
  let tail: Promise<unknown> = Promise.resolve()

  const rowsOf = (target: ActionTarget<T>) => targetRows(target)
  const countOf = (target: ActionTarget<T>) => {
    if (target.kind === ActionTargetKind.none) return 0
    if (target.kind === ActionTargetKind.query) return target.count
    return rowsOf(target).length
  }

  async function parseInput(input: unknown): Promise<I> {
    if (!options.input) {
      // Workaround: an action without an input schema takes no input; `I` is `void` for it.
      return assumeType<I>(input)
    }
    const result = await validate(options.input, input)
    if (!isValidationFailure(result)) return result.value
    const fields = result.issues.map((issue) => ({ path: issuePath(issue), message: issue.message }))
    const message = fields.map((field) => (field.path ? `${field.path}: ${field.message}` : field.message)).join("; ")
    throw new ServiceFailure(serviceError(ServiceErrorKind.validation, message, { fields }))
  }

  function start(target: ActionTarget<T>, input: I, run: ActionRunOptions): Promise<R> {
    const controller = new AbortController()
    const signal = linked(run.signal, controller)
    const done = runner(target, input, run, signal)
    const entry = { controller, done }
    inFlight = entry
    const clear = () => {
      if (inFlight === entry) inFlight = undefined
    }
    done.then(clear, clear)
    return done
  }

  const refreshes = () => {
    const extra = isFunction(options.invalidates) ? options.invalidates() : (options.invalidates ?? [])
    return [...new Set([...(options.resource ? [options.resource] : []), ...extra])]
  }

  const localized = new WeakMap<object, WeakMap<Locale, Action<T, I, R>>>()
  const sources = new WeakMap<object, Action<T, I, R>>()

  const visibleFor = (target: ActionTarget<T>, context: CheckContext = {}) => {
    const visible = options.visible
    if (!visible) return true
    const { session } = context
    if (target.kind === ActionTargetKind.query) return true
    const rows = rowsOf(target)
    return rows.length === 0 ? visible(undefined, session) : rows.some((row) => visible(row, session))
  }

  const offered = (target: ActionTarget<T>, session: Session | undefined) => {
    const visible = options.visible
    if (!visible) return true
    const rows = rowsOf(target)
    if (rows.length > 0) return rows.every((row) => visible(row, session))
    return target.kind !== ActionTargetKind.none || !scopes.includes(ActionScope.global) || visible(undefined, session)
  }

  function texts(locale: Locale | undefined) {
    const text = (value: Text | undefined) => resolveText(value, locale)
    const confirm = confirmIn(declared, locale, {})
    const labelFor = (row: T | undefined) =>
      textWith(options.label, locale, {}, row) ??
      (resourceKey === undefined
        ? undefined
        : lookup(locale, `resources.${resourceKey}.actions.${shortId(options.id, resourceKey)}`)) ??
      options.id
    return {
      label: labelFor(undefined),
      labelFor,
      description: text(options.description),
      confirm,
      confirmFor: (target: ActionTarget<T>) => {
        const count = countOf(target)
        return confirmIn(declared, locale, count === undefined ? {} : { count }, targetRow(target))
      },
      locale,
      successText: (result: R, count: number) => textOf(options.success, locale, { count }, result, count),
      check(target: ActionTarget<T>, given?: CheckContext | Session, legacyNotAllowed?: string): Allowed {
        const { session, notAllowed = "" } = checkContext(given, legacyNotAllowed)
        if (!offered(target, session))
          return { allowed: false, reason: packageText("actionNotOffered", undefined, locale) }
        const rows = rowsOf(target)
        const own =
          rows.length === 0
            ? [toAllowed(refusalIn(options.can?.(undefined, session), locale), notAllowed)]
            : rows.map((row) => toAllowed(refusalIn(options.can?.(row, session), locale), notAllowed))
        const resource = options.resource?.key
        const asked = options.requires === undefined || options.requires === false ? options.id : options.requires
        const asking = options.requires === false ? undefined : session
        const fromSession =
          rows.length === 0
            ? [toAllowed(asking?.can(asked, resource === undefined ? undefined : { resource }), notAllowed)]
            : rows.map((row) =>
                toAllowed(asking?.can(asked, resource === undefined ? undefined : { resource, row }), notAllowed),
              )
        const subjects = rows.length > 0 ? rows : options.resource ? [] : [undefined]
        const attenuated = options.requires === false ? agentAllows(session, options.id) : true
        return firstRefusal(
          ...own,
          ...fromSession,
          attenuated,
          capabilitiesAllow(options.capabilities, subjects, locale, session),
        )
      },
      failureText: (error: ServiceError) => textOf(options.failure, locale, { message: error.message }, error),
    }
  }

  const textsIn = perLocale(texts)
  const action: Action<T, I, R> = {
    id: options.id,
    options,
    ...texts(undefined),
    in(this: Action<T, I, R>, locale: Locale | undefined) {
      const from = sources.get(this) ?? this
      if (!locale) return from
      const byLocale = localized.get(from) ?? new WeakMap<Locale, Action<T, I, R>>()
      localized.set(from, byLocale)
      const known = byLocale.get(locale)
      if (known) return known
      const made: Action<T, I, R> = { ...from, ...texts(locale) }
      sources.set(made, from)
      byLocale.set(locale, made)
      return made
    },
    refreshes,
    visibleFor,
    scopes,
    destructive: declared?.tone === "destructive",
    parseInput,
    previews: options.preview !== undefined,
    preview(target, input, run = {}) {
      const preview = options.preview
      if (!preview) return Promise.reject(unavailableError(options.id, packageText("governance.noPreview")))
      if (run.session !== undefined && run.approved !== true) {
        const allowed = action.check(target, {
          session: run.session,
          notAllowed: run.notAllowed,
        })
        if (allowed !== true) return Promise.reject(unavailableError(options.id, allowed.reason))
      }
      const signal = run.signal ?? new AbortController().signal
      return preview(target, input, { signal, session: run.session })
    },
    execute(target, input, run = {}) {
      if (run.session !== undefined && run.approved !== true) {
        const allowed = action.check(target, { session: run.session, notAllowed: run.notAllowed })
        if (allowed !== true) return Promise.reject(unavailableError(options.id, allowed.reason))
      }
      if (inFlight && concurrency === Concurrency.block)
        return Promise.reject(
          new ServiceFailure(serviceError(ServiceErrorKind.conflict, `${options.id} is already running.`)),
        )
      if (inFlight && concurrency === Concurrency.switch) inFlight.controller.abort()
      if (concurrency === Concurrency.queue) {
        const next = tail.then(
          () => start(target, input, run),
          () => start(target, input, run),
        )
        tail = next.catch(() => undefined)
        return next
      }
      return start(target, input, run)
    },
    running: () => inFlight !== undefined,
    countOf,
    rowsOf,
  }
  return followAppLocale(action, ["label", "description", "confirm"], textsIn)
}

export function isAction(value: unknown): value is AnyAction {
  return isRecord(value) && isString(value.id) && isFunction(value.execute) && Array.isArray(value.scopes)
}

export function actionsOf(resource: { actions(): readonly unknown[] }): AnyAction[] {
  return resource.actions().filter(isAction)
}

export function messageOf<Value extends unknown[]>(
  option: ActionMessage<Value> | undefined,
  ...values: Value
): string | undefined {
  return textOf(option, undefined, {}, ...values)
}
