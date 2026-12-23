import { assumeType } from "../core/assume.ts"
import {
  ActionScope,
  type AgentPolicy,
  Concurrency,
  RefusalKind,
  TargetKind,
  FeedbackPlace,
  ServiceErrorKind,
} from "../core/constants.ts"
import { type CallContext, type CheckContext, type RunOptions } from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import type { AppError } from "../errors/define-errors.ts"
import { runEach, runOnce, targetRows, type Runner } from "./action-runners.ts"
import { errorKeysOf } from "./action-result.ts"
import { type BulkResult } from "./bulk.ts"
import { confirmIn, textWith } from "./action-text.ts"
import { declaredError, errorPath, errorReplyOf, outcomeWords, type OutcomeScreen } from "./action-outcome.ts"
import { isFunction, isOneOf, isString, valuesOf } from "../core/guards.ts"
import { combine, type Decision, deniedDecision, toDecision, unknownDecision } from "../core/decision.ts"
import { canDecision, Hidden, withheldDecision, type CanAnswer } from "../permissions/permissions.ts"
import { askCan, CanUnknown, type CanSource } from "./action-can.ts"
import { notAllowedIn } from "../core/server-refusal.ts"
import type { AnyResource, Resource } from "../resource/resource.ts"
import { isStandardSchema, isValidationFailure, issuePath, validate } from "../resource/standard-schema.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import type { Session } from "../session/session.ts"
import { callerRuns } from "./caller-runs.ts"
import { lookup, wordIn, wordsItself, type Locale } from "../i18n/locale.ts"
import type { CatalogPlace } from "../i18n/translate.ts"
import type { FieldsWords, NeedsMatch } from "../field/field-types.ts"
import { sourceLabels } from "../field/source-labels.ts"
import { followAppLocale, ownText, perLocale } from "../i18n/current-locale.ts"
import { actionNotOfferedEn, actorsEn, checkFailedEn } from "../i18n/catalog-en-parts.ts"
import type { AnyActionRequest } from "./action-request.ts"

import { actionCall, actionCheck, actionFlights, type Flight } from "./action-call.ts"
import { actionPlace, checkedInput, formOnly, ranInput } from "./action-input.ts"
import { listedRows, scopeOf, specOf, workOf } from "./action-spec.ts"
import { agentPolicyOf, barredAgent, declaredConfirm } from "./action-agent.ts"

import type {
  ActionConfirm,
  ActionOptions,
  OwnRunOptions,
  ActionSpec,
  BulkActionOptions,
  InputFields,
  InputOf,
  OwnBulkOptions,
  Invalidated,
  BulkScope,
} from "./action-options.ts"

const english = {
  actionNotOffered: actionNotOfferedEn,
  checkFailed: checkFailedEn,
  governance: actorsEn,
}

export type ActionTarget<T> =
  | { kind: typeof TargetKind.none }
  | { kind: typeof TargetKind.row; row: T }
  | { kind: typeof TargetKind.rows; rows: readonly T[] }
  | {
      kind: typeof TargetKind.query
      filter: unknown
      search?: string | undefined
      except: readonly unknown[]
      /** How many rows match, when the list knows: a confirmation or success message gets it as `{count}`. */
      count?: number | undefined
    }

// oxlint-disable-next-line typescript/no-explicit-any -- a list of actions mixes row, input and result types; each runs with its own
export type AnyAction = Action<any, any, any, any, any>

/**
 * `notAllowed` words a refusal of `check` when the session gives none. `approved` runs it without asking the session:
 * a person approved the call after the requester's check passed. */
export type ActionRunOptions = RunOptions & {
  notAllowed?: string | undefined
  approved?: boolean | undefined
}

/** An action's words: its label, its input's fields', and those of its confirmation and its notices. */
export type ActionWords<F, E extends string | number = string | number> = {
  readonly label: string
  readonly fields: FieldsWords<F>
  readonly description?: string
  readonly confirm?: {
    readonly title?: string
    readonly description?: string
    readonly confirmLabel?: string
    readonly cancelLabel?: string
  }
  readonly success?: string
  /** One sentence for any failure, or one per status or code, as its `error` says them. */
  readonly error?: string | { readonly [K in [E] extends [never] ? number : E]?: string }
}

/** `F` is its `input`'s fields, by which a translation words them. */
export type Action<T = unknown, I = void, R = unknown, E extends string | number = never, F = unknown> = {
  readonly id: string
  /** Its label and its fields', in the source language: what `translate` words in another. */
  readonly "~words": ActionWords<F, E>
  readonly "~catalog": CatalogPlace
  /** Carried by type only. */
  readonly "~types"?: { readonly row: T; readonly input: I; readonly result: R }
  /** What it declared, with its resource, and its `run` and `undo` over the target the package hands them. */
  readonly options: ActionSpec<T, I, R>
  /** The keys of its `error`, each `run`'s `reason` for it: `approveProject.errors.quotaExceeded`. */
  readonly errors: { readonly [K in E]: K }
  /** `labelFor(undefined)`. */
  readonly label: string
  /** The label for `row`: `label` as a function of the row, else the same for every row. */
  labelFor(row: T | undefined): string
  readonly description: string | undefined
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Action<T, I, R, E, F>
  /** `error` with the key of its own `error` it matches, by code, else status: `run`'s `reason`. */
  failureOf(error: AppError): AppError
  /** Its resource and `invalidates`. */
  refreshes(): readonly Invalidated[]
  /** Its `success` for this run, `false` for no notice, `undefined` for the app's words. Never throws. */
  successWords(result: R, screen: OutcomeScreen): string | false | undefined
  /** Its `error` reply for this error, as `successWords`. */
  errorWords(error: AppError, screen: OutcomeScreen): string | false | undefined
  /** The `request` it sends, or the one each of its rows does. */
  readonly request: AnyActionRequest | undefined
  /** `row` or `global`; a bulk action's is `row`. */
  readonly scope: ActionScope
  /** Whether it also runs on a selection: `defineBulkAction`'s. */
  readonly bulk: boolean
  readonly destructive: boolean
  /** What an agent may do with it: its `agent`, else `ask` when it confirms; `undefined` runs like a press. */
  readonly agent: AgentPolicy | undefined
  readonly confirm: ActionConfirm | undefined
  /** `confirm` worded for this target: a message in it gets `{ count }`, as `success` does ("Close 3 tickets?"). */
  confirmFor(target: ActionTarget<T>): ActionConfirm | undefined
  [actionCheck](target: ActionTarget<T>, context?: CheckContext): Decision
  /**
   * Whether it's shown for the target: its `can` doesn't answer `Hidden` for one of its rows at least, or for no target;
   * always for a query, whose rows aren't read. A check refuses a row it's hidden for.
   */
  visibleFor(target: ActionTarget<T>, context?: CheckContext): boolean
  parseInput(input: unknown): Promise<I>
  /** What its `check` says of `input` on `target` and the `required` fields it lacks while they show, worded, by field. */
  problemsOf(input: unknown, target: ActionTarget<T>, session?: Session): Readonly<Record<string, string>>
  /** `input` as it's sent on `target`: without the fields its rules hide for these values. */
  sentInput(input: unknown, target: ActionTarget<T>, session?: Session): unknown
  /** Its work alone, without the input's parsing, the checks, the confirmation or the audit: `app.as(user).run` is the way in. */
  readonly [actionCall]: (target: ActionTarget<T>, input: I, options?: ActionRunOptions) => Promise<R>
  readonly [actionFlights]: Map<string, Flight<R>>
  /** Whether a run is in flight: `session`'s own, or anyone's without one. */
  running(context?: { session?: Session | undefined }): boolean
  countOf(target: ActionTarget<T>): number | undefined
  rowsOf(target: ActionTarget<T>): readonly T[]
}

function targetRow<T>(target: ActionTarget<T>): T | undefined {
  return target.kind === TargetKind.row ? target.row : undefined
}

// oxlint-disable-next-line typescript/no-explicit-any -- a resource of these rows, whatever its ids and filters
type RowsOf<T> = Resource<T, any, any> | StandardSchema<unknown, T>

// Spec: a schema's rows have no service to send a `request` through.
type RowsWork<Rows> = Rows extends { readonly service: unknown } ? unknown : { request?: undefined }

/**
 * An action on a row of a resource: its `run` gets the row (nothing with `ActionScope.global`), the input and the
 * call's context; or it sends a `request` through the resource's service. Before the app has resources, a schema of
 * its rows goes first, with a `run` of its own. One on a selection is `defineBulkAction`.
 */
export function defineAction<
  T,
  const In = void,
  R = unknown,
  E extends string | number = never,
  const S extends ActionScope = typeof ActionScope.row,
  Rows extends RowsOf<T> = RowsOf<T>,
  const H extends PropertyKey = never,
>(
  rows: Rows & RowsOf<T>,
  options: ActionOptions<T, In, R, E, S, H> & RowsWork<Rows> & NeedsMatch<InputFields<In>>,
): Action<T, NoInfer<InputOf<In, H>>, R, E, NoInfer<InputFields<In>>>
/** An action of no resource, a command: its `run` gets the input and the call's context. */
export function defineAction<
  const In = void,
  R = unknown,
  E extends string | number = never,
  const H extends PropertyKey = never,
>(
  options: ActionOptions<undefined, In, R, E, typeof ActionScope.global, H> & NeedsMatch<InputFields<In>>,
): Action<undefined, NoInfer<InputOf<In, H>>, R, E, NoInfer<InputFields<In>>>
/**
 * An action on rows of type `T` that the app reads its own way, with no resource or schema: `defineAction<Order>()({
 * id, run: (order) => api.cancel(order.id) })`. Nothing of it runs to name the type.
 */
export function defineAction<T>(): RowAction<T>
export function defineAction<T, In, R, E extends string | number, S extends ActionScope, H extends PropertyKey>(
  first?: RowsOf<T> | ActionOptions<undefined, In, R, E, S, H>,
  second?: ActionOptions<T, In, R, E, S, H>,
):
  | Action<T, InputOf<In, H>, R, E, NoInfer<InputFields<In>>>
  | Action<undefined, InputOf<In, H>, R, E, NoInfer<InputFields<In>>>
  | RowAction<T> {
  if (first === undefined) return (options) => rowAction(undefined, options)
  if (!isRowsOf(first)) return rowAction(undefined, first, false)
  if (second === undefined) throw new TypeError("defineAction(resource, options) takes the action's options.")
  return rowAction(rowResource(first), second)
}

/** `defineAction<T>()`: the action of rows `T`, given its options. */
export type RowAction<T> = <
  const In = void,
  R = unknown,
  E extends string | number = never,
  const S extends ActionScope = typeof ActionScope.row,
  const H extends PropertyKey = never,
>(
  options: OwnRunOptions<T, In, R, E, S, H> & NeedsMatch<InputFields<In>>,
) => Action<T, NoInfer<InputOf<In, H>>, R, E, NoInfer<InputFields<In>>>

function rowAction<T, In, R, E extends string | number, S extends ActionScope, H extends PropertyKey>(
  resource: AnyResource | undefined,
  options: ActionOptions<T, In, R, E, S, H>,
  hasRows = true,
): Action<T, NoInfer<InputOf<In, H>>, R, E, NoInfer<InputFields<In>>> {
  const spec = specOf(resource, options, hasRows)
  return createAction(spec, spec.request, runOnce(spec, workOf(spec)))
}

// Spec: a resource has a service and a key, a schema its `~standard`; an action's options have neither.
function isRowsOf<T, O extends object>(value: RowsOf<T> | O): value is RowsOf<T> {
  return isStandardSchema(value) || ("key" in value && "service" in value)
}

function rowResource<T>(rows: RowsOf<T>): AnyResource | undefined {
  return isStandardSchema(rows) ? undefined : rows
}

/** An action over its target and an input of a type given: a workflow's transition, a sign-in. It runs `work`, and says the `request` it sends for the OpenAPI document. */
export function defineTransitionAction<T, I, R>(
  options: Omit<ActionSpec<T, I, R, never>, "run" | "request"> & { request: AnyActionRequest | undefined },
  work: (target: ActionTarget<T>, input: I, context: CallContext) => Promise<R>,
): Action<T, I, R> {
  const { request, ...rest } = options
  return createAction<T, I, R>({ ...rest, run: work }, request, runOnce(rest, work))
}

/**
 * An action on one row and on a selection of a resource, by `each` row, one `batch` or a `request`: resolves with the
 * rows it changed and the ones it didn't, with their reasons, instead of rejecting whole. A schema of the rows goes
 * first before the app has resources, with `each` or `batch`.
 */
export function defineBulkAction<
  T,
  const In = void,
  E extends string | number = never,
  Rows extends RowsOf<T> = RowsOf<T>,
  const H extends PropertyKey = never,
>(
  rows: Rows & RowsOf<T>,
  options: BulkActionOptions<T, In, E, H> & RowsWork<Rows> & NeedsMatch<InputFields<In>>,
): Action<T, InputOf<In, H>, BulkResult<T>, E, InputFields<In>>
/**
 * A bulk action on rows of type `T` that the app reads its own way, with no resource or schema:
 * `defineBulkAction<Invoice>()({ id, batch: (rows) => api.pay(rows.map((row) => row.id)) })`.
 */
export function defineBulkAction<T>(): BulkRowAction<T>
export function defineBulkAction<T, In, E extends string | number, H extends PropertyKey>(
  resource?: RowsOf<T>,
  options?: BulkActionOptions<T, In, E, H>,
): Action<T, InputOf<In, H>, BulkResult<T>, E, InputFields<In>> | BulkRowAction<T> {
  if (resource === undefined) return (own) => bulkAction(undefined, own)
  if (options === undefined) throw new TypeError("defineBulkAction(resource, options) takes the action's options.")
  return bulkAction(rowResource(resource), options)
}

/** `defineBulkAction<T>()`: the bulk action of rows `T`, given its options. */
export type BulkRowAction<T> = <
  const In = void,
  E extends string | number = never,
  const H extends PropertyKey = never,
>(
  options: OwnBulkOptions<T, In, E, H> & NeedsMatch<InputFields<In>>,
) => Action<T, InputOf<In, H>, BulkResult<T>, E, InputFields<In>>

function bulkAction<T, In, E extends string | number, H extends PropertyKey>(
  owner: AnyResource | undefined,
  options: BulkActionOptions<T, In, E, H>,
): Action<T, InputOf<In, H>, BulkResult<T>, E, InputFields<In>> {
  type I = InputOf<In, H>
  const { each: _each, parallel: _parallel, batch: _batch, request, ...rest } = options
  const unused = () => Promise.reject(new TypeError(`${options.id} runs row by row.`))
  const spec = specOf<T, In, BulkResult<T>, E, BulkScope, H>(owner, { ...rest, run: unused }, true, true)
  const each = runEach({ ...options, resource: owner })
  // Spec: a select-all by query runs on every row that matches, read first, as a `defineAction`'s does.
  const runner: Runner<T, I, BulkResult<T>> = async (target, input, run, signal) =>
    each(await listedRows(owner, target, { signal, session: run.session, router: run.router }), input, run, signal)
  return createAction<T, I, BulkResult<T>, E, InputFields<In>>(spec, request, runner)
}

/** Whether `action` may run on `target` for the session: what `app.as(user).check(action, { on })` answers, for the package's parts. */
export function checkAction<T, I, R, E extends string | number>(
  action: Action<T, I, R, E>,
  target: ActionTarget<T>,
  context?: CheckContext,
): Decision {
  return action[actionCheck](target, context)
}

function sourceWords<T, I, R, E extends string | number, F>(options: ActionSpec<T, I, R, E>): ActionWords<F, E> {
  return {
    label: isString(options.label) ? options.label : options.id,
    fields: sourceLabels<F>(options.inputFields ?? {}),
  }
}

function createAction<T, I, R, E extends string | number = never, F = unknown>(
  options: ActionSpec<T, I, R, E>,
  request: AnyActionRequest | undefined,
  runner: Runner<T, I, R>,
): Action<T, I, R, E, F> {
  const { success } = options
  if (isString(success) && isOneOf(valuesOf(FeedbackPlace), success))
    throw new TypeError(`"${options.id}": \`success\` is its notice's words, and \`false\` shows none.`)
  const scope =
    options.bulk === true ? ActionScope.row : scopeOf(options.scope, options.resource !== undefined, options.id)
  const bulk = options.bulk === true
  const declared = declaredConfirm(options)
  const place = actionPlace(options.id, options.resource?.key)
  const agent = agentPolicyOf(options, declared)
  const concurrency = options.concurrency ?? Concurrency.block
  const runs = callerRuns(concurrency)

  const rowsOf = (target: ActionTarget<T>) => targetRows(target)
  const countOf = (target: ActionTarget<T>) => {
    if (target.kind === TargetKind.none) return 0
    if (target.kind === TargetKind.query) return target.count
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

  const formKeys = formOnly(options.inputFields)
  const problemsIn = (locale: Locale | undefined) => (input: unknown, target: ActionTarget<T>, session?: Session) => {
    const row = targetRow(target)
    const { missing } = ranInput(options, input, { row, session }, locale)
    const problems = Object.entries({ ...checkedInput(options, input, row, locale), ...missing })
    // Spec: a run without the form lacks the fields that are only in it, so no rule about one can refuse it.
    return Object.fromEntries(problems.filter(([key]) => !formKeys.has(key)))
  }

  const refreshes = () => {
    const extra = isFunction(options.invalidates) ? options.invalidates() : (options.invalidates ?? [])
    return [...new Set([...(options.resource ? [options.resource] : []), ...extra])]
  }

  const localized = new WeakMap<object, WeakMap<Locale, Action<T, I, R, E, F>>>()
  const sources = new WeakMap<object, Action<T, I, R, E, F>>()

  // Spec: `can` is asked once per row, and once with `row: undefined` where there's none: a global action, ⌘K, an
  // agent's list, a select-all.
  const answersFor = (target: ActionTarget<T>, session: CanSource): readonly (CanAnswer | CanUnknown | undefined)[] => {
    const rows = target.kind === TargetKind.query ? [] : rowsOf(target)
    const asked = rows.length > 0 ? rows : [undefined]
    return asked.map((row) => askCan(options.can, session, row, options.id))
  }

  const visibleFor = (target: ActionTarget<T>, context: CheckContext = {}) =>
    options.can === undefined || answersFor(target, context.session).some((answer) => answer !== Hidden)

  function texts(locale: Locale | undefined) {
    const needsRow = scope === ActionScope.row && !bulk
    const confirm = confirmIn(declared, locale, {}, { key: place.key, needsRow })
    const labelFor = (row: T | undefined) =>
      (wordsItself(options.label) ? undefined : lookup(locale, place.key("label"))) ??
      textWith(options.label, locale, {}, row) ??
      options.id
    return {
      label: labelFor(undefined),
      labelFor,
      description: wordIn(options.description, place.key("description"), locale),
      confirm,
      confirmFor: (target: ActionTarget<T>) => {
        const count = countOf(target)
        return confirmIn(declared, locale, count === undefined ? {} : { count }, {
          key: place.key,
          row: targetRow(target),
          needsRow,
        })
      },
      locale,
      problemsOf: problemsIn(locale),
      successWords: (result: R, screen: OutcomeScreen) =>
        outcomeWords(options.success, result, screen, { locale, id: options.id, key: place.key("success") }),
      [actionCheck](target: ActionTarget<T>, { session, notAllowed }: CheckContext = {}): Decision {
        const withheld = withheldDecision(session, locale)
        if (withheld !== undefined) return withheld
        const barred = barredAgent(agent, session)
        if (barred !== undefined) {
          const who = barred === "" ? ownText(english, "governance.agent", undefined, locale) : barred
          const use = labelFor(targetRow(target))
          return deniedDecision(ownText(english, "governance.notGranted", { agent: who, use }, locale), {
            code: RefusalKind.unavailable,
            rule: `${options.id}:agent`,
          })
        }
        const refusal = notAllowed === undefined || notAllowed === "" ? notAllowedIn(locale) : notAllowed
        const hidden = ownText(english, "actionNotOffered", undefined, locale)
        const rule = `${options.id}:can`
        const decide = (answer: CanAnswer | CanUnknown | undefined) =>
          answer === CanUnknown.failed
            ? unknownDecision(ownText(english, "checkFailed", undefined, locale), rule)
            : canDecision(answer, { notAllowed: refusal, locale, rule, hidden })
        const attenuated = session?.attenuation?.(options.id) ?? true
        return combine(...answersFor(target, session).map(decide), toDecision(attenuated, refusal))
      },
      errorWords: (error: AppError, screen: OutcomeScreen) => {
        const { key, reply } = errorReplyOf(options.error, error)
        return outcomeWords(reply, error, screen, { locale, id: options.id, key: place.key(errorPath(key)) })
      },
    }
  }

  const textsIn = perLocale(texts)
  const action: Action<T, I, R, E, F> = {
    id: options.id,
    "~words": sourceWords(options),
    "~catalog": place,
    options,
    errors: errorKeysOf(options.id, options.error),
    failureOf: (error) => declaredError(options.error, error, place),
    ...texts(undefined),
    in(this: Action<T, I, R, E, F>, locale: Locale | undefined) {
      const from = sources.get(this) ?? this
      if (!locale) return from
      const byLocale = localized.get(from) ?? new WeakMap<Locale, Action<T, I, R, E, F>>()
      localized.set(from, byLocale)
      const known = byLocale.get(locale)
      if (known) return known
      const made: Action<T, I, R, E, F> = { ...from, ...texts(locale) }
      sources.set(made, from)
      byLocale.set(locale, made)
      return made
    },
    refreshes,
    visibleFor,
    request,
    scope,
    bulk,
    destructive: declared?.tone === "destructive",
    agent,
    parseInput,
    sentInput: (input, target, session) =>
      ranInput(options, input, { row: targetRow(target), session }, undefined).input,
    [actionCall]: (target, input, run = {}) =>
      runs.call(run.session, run.signal, (signal) => runner(target, input, run, signal)),
    [actionFlights]: new Map(),
    running: runs.running,
    countOf,
    rowsOf,
  }
  return followAppLocale(action, ["label", "description", "confirm"], textsIn)
}
