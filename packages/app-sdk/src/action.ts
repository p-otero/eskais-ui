import { assumeType } from "./assume.ts"
import { ActionScope, ActionTargetKind, Concurrency, ServiceErrorKind } from "./constants.ts"
import type { CallContext } from "./contracts.ts"
import { ServiceFailure, serviceError, type ServiceError } from "./errors.ts"
import { isFunction, isRecord, isString } from "./guards.ts"
import { firstRefusal, toAllowed, type Allowed, type Refusal } from "./refusal.ts"
import type { AnyResource, ToneName } from "./resource.ts"
import { isValidationFailure, issuePath, validate, type StandardSchema } from "./schema.ts"
import type { Session } from "./session.ts"

export type ActionTarget<T> =
  | { kind: typeof ActionTargetKind.none }
  | { kind: typeof ActionTargetKind.row; row: T }
  | { kind: typeof ActionTargetKind.rows; rows: readonly T[] }
  | { kind: typeof ActionTargetKind.query; filter: unknown; search?: string | undefined; except: readonly unknown[] }

export type ActionConfirm = {
  title?: string
  description?: string
  /** `destructive` puts `data-agent-confirm` on the confirm button: an agent needs a person's approval. */
  tone?: ToneName
  confirmLabel?: string
}

export type ActionOptions<T, I, R> = {
  /** `customers.block`: also the agents' tool name. */
  id: string
  label: string
  /** An icon component. */
  icon?: unknown
  description?: string
  /** Where it shows: a row, a record and bulk selection. */
  resource?: AnyResource
  /** `ActionScope.row` by default when there's a `resource`, `ActionScope.global` otherwise. */
  scope?: ActionScope | readonly ActionScope[]
  /** Asks for this input in a `FormDialog` before running. */
  input?: StandardSchema<unknown, I>
  confirm?: boolean | ActionConfirm
  /** Combined with the session's `can(id, …)`; a refusal disables the trigger and shows why. */
  can?: (row?: T) => boolean | Refusal
  run: (target: ActionTarget<T>, input: I, context: CallContext) => Promise<R>
  /** The row as it will be: shown at once, rolled back on failure. */
  optimistic?: (row: T, input: I) => T
  /** Adds Undo to the success toast. */
  undo?: (target: ActionTarget<T>, result: R, context: CallContext) => Promise<void>
  /** Resources refreshed afterwards; its own resource always is. */
  invalidates?: readonly AnyResource[]
  success?: string | ((result: R, count: number) => string) | false
  failure?: string | ((error: ServiceError) => string) | false
  /** `"mod+b"`. */
  shortcut?: string
  /** What a second run does while one is going: `block` refuses it, `switch` aborts the first, `queue` waits. */
  concurrency?: Concurrency
}

/** An action of any row, input and result, for lists of actions. */
// oxlint-disable-next-line typescript/no-explicit-any -- a list of actions mixes row, input and result types; each runs with its own
export type AnyAction = Action<any, any, any>

export type ActionRunOptions = { session?: Session | undefined; signal?: AbortSignal | undefined }

export type Action<T = unknown, I = void, R = unknown> = {
  readonly id: string
  readonly options: ActionOptions<T, I, R>
  readonly label: string
  readonly scopes: readonly ActionScope[]
  /** Its confirm has the destructive tone: agents need a person's approval. */
  readonly destructive: boolean
  readonly confirm: ActionConfirm | undefined
  /** Whether it may run on this target, here and in the session. */
  check(target: ActionTarget<T>, session?: Session, notAllowed?: string): Allowed
  /** Validates `input` against the action's schema; rejects with a validation `ServiceFailure`. */
  parseInput(input: unknown): Promise<I>
  /** Runs it with its concurrency rule. Rejects with a `ServiceFailure`. */
  execute(target: ActionTarget<T>, input: I, options?: ActionRunOptions): Promise<R>
  /** Whether a run is going. */
  running(): boolean
  /** How many rows a target reaches, when known. */
  countOf(target: ActionTarget<T>): number | undefined
  /** Its rows, for a row or rows target. */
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

/** Any operation with consequences: confirm, pending, optimistic, toast, retry, undo, permissions and agents. */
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

/** Whether a value is an action from `defineAction`. */
export function isAction(value: unknown): value is AnyAction {
  return isRecord(value) && isString(value.id) && isFunction(value.execute) && Array.isArray(value.scopes)
}

/** A resource's own actions, as `defineAction` made them. */
export function actionsOf(resource: { actions(): readonly unknown[] }): AnyAction[] {
  return resource.actions().filter(isAction)
}

/** A success or failure text: the option's string, its function's answer, or nothing. */
export function messageOf<Value extends unknown[]>(
  option: string | ((...values: Value) => string) | false | undefined,
  ...values: Value
): string | undefined {
  if (option === undefined || option === false) return undefined
  return isFunction(option) ? option(...values) : option
}
