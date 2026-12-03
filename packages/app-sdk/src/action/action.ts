import { assumeType } from "../core/assume.ts"
import { ActionScope, ActionTargetKind, Concurrency, ServiceErrorKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { ServiceFailure, serviceError, type ServiceError } from "../core/errors.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { firstRefusal, toAllowed, type Allowed, type Refusal } from "../core/refusal.ts"
import type { AnyResource, ToneName } from "../resource/resource.ts"
import { isValidationFailure, issuePath, validate, type StandardSchema } from "../resource/schema.ts"
import type { Session } from "../session/session.ts"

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

export type ActionOptions<T, I, R> = {
  id: string
  label: string
  icon?: unknown
  description?: string
  resource?: AnyResource
  /** `ActionScope.row` by default when there's a `resource`, `ActionScope.global` otherwise. */
  scope?: ActionScope | readonly ActionScope[]
  input?: StandardSchema<unknown, I>
  confirm?: boolean | ActionConfirm
  can?: (row?: T) => boolean | Refusal
  run: (target: ActionTarget<T>, input: I, context: CallContext) => Promise<R>
  optimistic?: (row: T, input: I) => T
  undo?: (target: ActionTarget<T>, result: R, context: CallContext) => Promise<void>
  /** Resources refreshed afterwards; its own resource always is. */
  invalidates?: readonly AnyResource[]
  success?: string | ((result: R, count: number) => string) | false
  failure?: string | ((error: ServiceError) => string) | false
  shortcut?: string
  /** What a second run does while one is going: `block` refuses it, `switch` aborts the first, `queue` waits. */
  concurrency?: Concurrency
}

// oxlint-disable-next-line typescript/no-explicit-any -- a list of actions mixes row, input and result types; each runs with its own
export type AnyAction = Action<any, any, any>

export type ActionRunOptions = { session?: Session | undefined; signal?: AbortSignal | undefined }

export type Action<T = unknown, I = void, R = unknown> = {
  readonly id: string
  readonly options: ActionOptions<T, I, R>
  readonly label: string
  readonly scopes: readonly ActionScope[]
  readonly destructive: boolean
  readonly confirm: ActionConfirm | undefined
  check(target: ActionTarget<T>, session?: Session, notAllowed?: string): Allowed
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

export function defineAction<T = unknown, I = void, R = unknown>(options: ActionOptions<T, I, R>): Action<T, I, R> {
  const scopes = scopesOf(options.scope, options.resource !== undefined)
  const confirm = options.confirm === true ? {} : options.confirm === false ? undefined : options.confirm
  const concurrency = options.concurrency ?? Concurrency.block
  let inFlight: { controller: AbortController; done: Promise<unknown> } | undefined
  let tail: Promise<unknown> = Promise.resolve()

  const rowsOf = (target: ActionTarget<T>): readonly T[] => {
    if (target.kind === ActionTargetKind.row) return [target.row]
    if (target.kind === ActionTargetKind.rows) return target.rows
    return []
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
    const done = options.run(target, input, { signal: linked(run.signal, controller), session: run.session })
    const entry = { controller, done }
    inFlight = entry
    const clear = () => {
      if (inFlight === entry) inFlight = undefined
    }
    done.then(clear, clear)
    return done
  }

  return {
    id: options.id,
    options,
    label: options.label,
    scopes,
    destructive: confirm?.tone === "destructive",
    confirm,
    check(target, session, notAllowed = "") {
      const rows = rowsOf(target)
      const own =
        rows.length === 0
          ? [toAllowed(options.can?.(), notAllowed)]
          : rows.map((row) => toAllowed(options.can?.(row), notAllowed))
      const resource = options.resource?.key
      const fromSession =
        rows.length === 0
          ? [toAllowed(session?.can(options.id, resource === undefined ? undefined : { resource }), notAllowed)]
          : rows.map((row) =>
              toAllowed(session?.can(options.id, resource === undefined ? undefined : { resource, row }), notAllowed),
            )
      return firstRefusal(...own, ...fromSession)
    },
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
    countOf(target) {
      if (target.kind === ActionTargetKind.none) return 0
      if (target.kind === ActionTargetKind.query) return undefined
      return rowsOf(target).length
    },
    rowsOf,
  }
}

export function isAction(value: unknown): value is AnyAction {
  return isRecord(value) && isString(value.id) && isFunction(value.execute) && Array.isArray(value.scopes)
}

export function actionsOf(resource: { actions(): readonly unknown[] }): AnyAction[] {
  return resource.actions().filter(isAction)
}

export function messageOf<Value extends unknown[]>(
  option: string | ((...values: Value) => string) | false | undefined,
  ...values: Value
): string | undefined {
  if (option === undefined || option === false) return undefined
  return isFunction(option) ? option(...values) : option
}
