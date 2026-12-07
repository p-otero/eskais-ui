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
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { firstRefusal, toAllowed, type Allowed, type Refusal } from "../core/refusal.ts"
import type { AnyResource, ToneName } from "../resource/resource.ts"
import { isValidationFailure, issuePath, validate, type StandardSchema } from "../resource/schema.ts"
import type { RegisteredOperation } from "../permissions/permissions.ts"
import type { Session } from "../session/session.ts"
import {
  isMessageRef,
  lookup,
  refusalIn,
  resolveText,
  type Locale,
  type MessageRef,
  type Text,
  type TextRefusal,
} from "../i18n/locale.ts"
import { followAppLocale, localeOr, perLocale } from "../i18n/app-locale.ts"

export type ActionTarget<T> =
  | { kind: typeof ActionTargetKind.none }
  | { kind: typeof ActionTargetKind.row; row: T }
  | { kind: typeof ActionTargetKind.rows; rows: readonly T[] }
  | { kind: typeof ActionTargetKind.query; filter: unknown; search?: string | undefined; except: readonly unknown[] }

export type ActionConfirm = {
  title?: string
  description?: string
  tone?: ToneName
  confirmLabel?: string
}

export type ActionConfirmDef = {
  title?: Text
  description?: Text
  tone?: ToneName
  confirmLabel?: Text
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
  /** Default `resources.<resource>.actions.<id>` in the locale, with the id past `<resource>.`. */
  label?: Text
  icon?: unknown
  description?: Text
  resource?: AnyResource
  /** `ActionScope.row` by default when there's a `resource`, `ActionScope.global` otherwise. */
  scope?: ActionScope | readonly ActionScope[]
  input?: StandardSchema<unknown, I>
  confirm?: boolean | ActionConfirmDef
  /**
   * A refusal's reason may be a message, worded in the `DataLayer`'s locale. `session` is the signed-in person's, so a
   * rule can name the record's owner: `(row, session) => (isRecord(session?.user) && session.user.id === row?.authorId)`.
   */
  can?: (row: T | undefined, session: Session | undefined) => boolean | Refusal | TextRefusal
  /** Asked of the session instead of the action's id. */
  requires?: RegisteredOperation
  /** Asked of each row after the permission; the first refusal's reason turns it off and refuses an agent's call. */
  capabilities?: readonly Capability<T>[]
  run: (target: ActionTarget<T>, input: I, context: CallContext) => Promise<R>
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

export type ActionRunOptions = RunOptions

export type Action<T = unknown, I = void, R = unknown> = {
  readonly id: string
  readonly options: ActionOptions<T, I, R>
  readonly label: string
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
  parseInput(input: unknown): Promise<I>
  execute(target: ActionTarget<T>, input: I, options?: ActionRunOptions): Promise<R>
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

function textWith(text: Text | undefined, locale: Locale | undefined, values: Readonly<Record<string, unknown>>) {
  if (!isMessageRef(text)) return resolveText(text, locale)
  return localeOr(locale).t(text.key, { ...values, ...text.values })
}

function confirmIn(
  declared: ActionConfirmDef | undefined,
  locale: Locale | undefined,
  values: Readonly<Record<string, unknown>>,
): ActionConfirm | undefined {
  if (!declared) return undefined
  const title = textWith(declared.title, locale, values)
  const description = textWith(declared.description, locale, values)
  const confirmLabel = textWith(declared.confirmLabel, locale, values)
  return {
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(declared.tone === undefined ? {} : { tone: declared.tone }),
    ...(confirmLabel === undefined ? {} : { confirmLabel }),
  }
}

function textOf<Value extends unknown[]>(
  message: ActionMessage<Value> | undefined,
  locale: Locale | undefined,
  values: Readonly<Record<string, unknown>>,
  ...args: Value
): string | undefined {
  if (message === undefined || message === false) return undefined
  const made = isFunction(message) ? message(...args) : message
  if (isMessageRef(made)) return localeOr(locale).t(made.key, { ...values, ...made.values })
  return made
}

type Runner<T, I, R> = (target: ActionTarget<T>, input: I, run: ActionRunOptions, signal: AbortSignal) => Promise<R>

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
    if (target.kind === ActionTargetKind.query) return undefined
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

  function texts(locale: Locale | undefined) {
    const text = (value: Text | undefined) => resolveText(value, locale)
    const confirm = confirmIn(declared, locale, {})
    return {
      label:
        text(options.label) ??
        (resourceKey === undefined
          ? undefined
          : lookup(locale, `resources.${resourceKey}.actions.${shortId(options.id, resourceKey)}`)) ??
        options.id,
      description: text(options.description),
      confirm,
      confirmFor: (target: ActionTarget<T>) => {
        const count = countOf(target)
        return confirmIn(declared, locale, count === undefined ? {} : { count })
      },
      locale,
      successText: (result: R, count: number) => textOf(options.success, locale, { count }, result, count),
      check(target: ActionTarget<T>, given?: CheckContext | Session, legacyNotAllowed?: string): Allowed {
        const { session, notAllowed = "" } = checkContext(given, legacyNotAllowed)
        const rows = rowsOf(target)
        const own =
          rows.length === 0
            ? [toAllowed(refusalIn(options.can?.(undefined, session), locale), notAllowed)]
            : rows.map((row) => toAllowed(refusalIn(options.can?.(row, session), locale), notAllowed))
        const resource = options.resource?.key
        const asked = options.requires ?? options.id
        const fromSession =
          rows.length === 0
            ? [toAllowed(session?.can(asked, resource === undefined ? undefined : { resource }), notAllowed)]
            : rows.map((row) =>
                toAllowed(session?.can(asked, resource === undefined ? undefined : { resource, row }), notAllowed),
              )
        const subjects = rows.length > 0 ? rows : options.resource ? [] : [undefined]
        return firstRefusal(...own, ...fromSession, capabilitiesAllow(options.capabilities, subjects, locale))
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
    scopes,
    destructive: declared?.tone === "destructive",
    parseInput,
    execute(target, input, run = {}) {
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
