import { defineTransitionAction, type Action, type AnyAction } from "../action/action.ts"
import type { ActionConfirmDef, ActionDefaults, ActionMessage, ActionText } from "../action/action-options.ts"
import type { ActionFields } from "../action/action-fields.ts"
import { requestPerTarget, sendRequest, type ActionRequest, type ActionRequestCall } from "../action/action-request.ts"
import type { Capability } from "../capability/capability.ts"
import { assumeType } from "../core/assume.ts"
import { ActionScope, ActionTargetKind, Idempotency, ServiceErrorKind } from "../core/constants.ts"
import type { CallContext, CheckContext } from "../core/contracts.ts"
import { extendFollowing, localeOr } from "../i18n/app-locale.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import {
  firstRefusal,
  isRefusal,
  refusalReason,
  refuse,
  unavailableError,
  type Allowed,
  type Refusal,
} from "../core/refusal.ts"
import type { WorkflowLabels } from "../core/workflow-labels.ts"
import { format, ListJoin } from "../i18n/fmt.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import { IssueCode } from "../i18n/messages.ts"
import { lookup, resolveText, type Locale, type Text, type TextRefusal } from "../i18n/locale.ts"
import type { RegisteredOperation } from "../permissions/permissions.ts"
import type { AnyResource, Resource, ToneName } from "../resource/resource-types.ts"
import { isValidationFailure, issuePath, validate, type StandardSchema } from "../resource/schema.ts"
import type { Session } from "../session/session.ts"
import type { Values } from "../values/values.ts"

/**
 * The backend's endpoint for a transition, `{ path: "{id}/approve" }`, as an action's `request`. Its `body` function
 * also gets the state it goes `to`.
 */
export type TransitionRequest<T, V extends string, I = unknown> = ActionRequest<
  T,
  I,
  unknown,
  ActionRequestCall<T> & { readonly to: V }
>

export type TransitionDef<T, V extends string, I = void> = {
  from: readonly V[]
  to: V
  /** Default `resources.<key>.actions.<transition>` in the locale, else "Move to <state>". */
  label?: Text
  description?: Text
  /** Asked of the session instead of the action's id; `false` asks it nothing, leaving the rule to `when`. */
  requires?: RegisteredOperation | false
  /** After the state and the session: a record or ownership rule. A refusal's reason may be a message. */
  when?: (row: T, session: Session | undefined) => boolean | Refusal | TextRefusal
  capabilities?: readonly Capability<T>[]
  /** What the transition asks first, as a reason; it opens a dialog in `ResourceStatus`. */
  input?: StandardSchema<unknown, I>
  /** Its input's fields as the dialog shows them, as an action's. */
  fields?: ActionFields<T>
  /** What the dialog opens with, as an action's. */
  defaults?: ActionDefaults<T>
  /** A `tone: "destructive"` confirmation makes the transition destructive: agents need a person's approval. */
  confirm?: boolean | ActionConfirmDef
  /** Default the service's update of the field to `to` and of the input's fields, with the row's version. */
  run?(row: T, input: I, context: CallContext): Promise<unknown>
  /** Its own endpoint, over the workflow's `request`; the body is the input. A `run` goes before either. */
  request?: TransitionRequest<T, V, I>
  /** `ActionScope.row` by default. */
  scope?: ActionScope | readonly ActionScope[]
  invalidates?: readonly AnyResource[] | (() => readonly AnyResource[])
  success?: ActionMessage<[result: unknown, count: number]>
  shortcut?: string
  /** `Idempotency.idempotent` for the default `run`, which sets a value; none for your own. */
  idempotency?: Idempotency
}

/** Each transition's input by its name. */
export type TransitionInputs = Readonly<Record<string, unknown>>

export type Transitions<T, V extends string, Inputs extends TransitionInputs> = {
  readonly [Name in keyof Inputs]: TransitionDef<T, V, Inputs[Name]>
}

export type WorkflowOptions<T, Id, F, V extends string, Inputs extends TransitionInputs> = {
  resource: Resource<T, Id, F>
  field: keyof T & string
  states: Values<V>
  /** Without it, every state goes to every other: one transition per state, named by its value. */
  transitions?: Transitions<T, V, Inputs>
  /** Nothing leaves them. */
  final?: readonly V[]
  /**
   * One endpoint every transition goes to, `{ path: "{id}/move" }`: the body is the state by the `field`'s name, then
   * the input. A transition's own `request` or `run` goes before it.
   */
  request?: TransitionRequest<T, V>
  /** For every transition, after its own `when`. */
  when?: (row: T, session: Session | undefined) => boolean | Refusal | TextRefusal
}

/** What `move` takes: the state to go to and the input of the transition that reaches it. */
export type MoveInput = { to: string } & Readonly<Record<string, unknown>>

export type WorkflowStep<T> = {
  /** The transition's name. */
  readonly id: string
  readonly action: Action<T, unknown, unknown>
  readonly to: string
  readonly label: string
  readonly toLabel: string
  readonly tone: ToneName | undefined
  readonly allowed: Allowed
  readonly reason: string | undefined
  readonly destructive: boolean
  /** It asks for input first. */
  readonly asks: boolean
}

export type Workflow<T, V extends string, Inputs extends TransitionInputs> = {
  /** What `defineWorkflow` was given. */
  // oxlint-disable-next-line typescript/no-explicit-any -- the resource's id and filter types aren't part of the workflow's type; nothing reads them through it
  readonly options: WorkflowOptions<T, any, any, V, Inputs>
  readonly resource: AnyResource
  readonly field: string
  readonly states: Values<V>
  readonly final: readonly V[]
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached: for one language other than the app's (an English log line). */
  in(locale: Locale | undefined): Workflow<T, V, Inputs>
  /** One `defineAction` per transition, `<resource>.<transition>`. */
  readonly actions: { readonly [Name in keyof Inputs]: Action<T, Inputs[Name], unknown> }
  /** `<resource>.set<Field>`: any transition by its target, `{ to, ...input }`; for agents and boards. */
  readonly move: Action<T, MoveInput, unknown>
  /** The transitions' actions, then `move`: for a resource's `actions`. */
  all(): readonly AnyAction[]
  stateOf(row: T): V | undefined
  is(row: T, state: V): boolean
  label(row: T): string
  tone(row: T): ToneName | undefined
  /** The transitions that leave the row's state, each allowed or with why not. */
  steps(row: T, context?: CheckContext): readonly WorkflowStep<T>[]
  /** The transition that takes the row to `to`: the first allowed, else the first, with why not. */
  stepTo(row: T, to: string, context?: CheckContext): WorkflowStep<T> | undefined
  /** Whether a transition takes the row to `to`: a board's `accepts`. */
  checkMove(row: T, to: string, context?: CheckContext): Allowed
}

const capitalized = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

const wordsOf = (locale: Locale | undefined): WorkflowLabels => dataLabelsOf(localeOr(locale)).workflow

function freeTransitions<T, V extends string>(list: readonly V[]): Transitions<T, V, TransitionInputs> {
  return Object.fromEntries(list.map((to) => [to, { from: list.filter((state) => state !== to), to }]))
}

function inputRest(input: MoveInput): Record<string, unknown> {
  const { to: _to, ...rest } = input
  return rest
}

async function parsed(schema: StandardSchema | undefined, input: unknown): Promise<unknown> {
  if (!schema) return undefined
  const result = await validate(schema, input)
  if (!isValidationFailure(result)) return result.value
  const fields = result.issues.map((issue) => ({ path: issuePath(issue), message: issue.message }))
  throw new ServiceFailure(
    serviceError(ServiceErrorKind.validation, fields.map((field) => field.message).join("; "), { fields }),
  )
}

/**
 * A status field's states, transitions and guards, declared once. Each transition is a real `defineAction`, so
 * buttons, menus, the palette and agents run it and refuse it with the reason; `move` reaches any of them by target.
 */
export function defineWorkflow<T, Id, F, V extends string, Inputs extends TransitionInputs = Readonly<Record<V, void>>>(
  options: WorkflowOptions<T, Id, F, V, Inputs>,
): Workflow<T, V, Inputs> {
  const { resource, field, states } = options
  const final: readonly V[] = options.final ?? []
  const declared: Transitions<T, V, TransitionInputs> = options.transitions ?? freeTransitions<T, V>(states.list)
  const names = Object.keys(declared)
  const stateOf = (row: T): V | undefined => states.parse(isRecord(row) ? row[field] : undefined)
  const stateLabel = (state: string, locale: Locale | undefined) => states.in(locale).label(state)

  const owner: AnyResource = resource
  const write = (row: T, to: V, input: unknown, context: CallContext): Promise<unknown> =>
    owner.service.update(
      owner.idOf(row),
      { ...(isRecord(input) ? input : {}), [field]: to },
      { ...context, version: owner.versionOf(row) },
    )

  function requestOf(def: TransitionDef<T, V, unknown>): ActionRequest<T, unknown, unknown> | undefined {
    const request = def.request ?? options.request
    if (def.run || request === undefined) return undefined
    const { body, ...rest } = request
    if (isFunction(body)) return { ...rest, body: (input, call) => body(input, { ...call, to: def.to }) }
    const state = def.request ? {} : { [field]: def.to }
    return body === undefined && def.request ? rest : { ...rest, body: { ...state, ...body } }
  }

  function runOf(def: TransitionDef<T, V, unknown>) {
    const request = requestOf(def)
    return (row: T, input: unknown, context: CallContext): Promise<unknown> => {
      if (def.run) return def.run(row, input, context)
      if (request) return sendRequest(owner, request, { kind: ActionTargetKind.row, row }, input, context)
      return write(row, def.to, input, context)
    }
  }

  function stateRefusal(name: string, def: TransitionDef<T, V, unknown>, row: T): TextRefusal | undefined {
    const state = stateOf(row) ?? ""
    if (def.from.some((from) => from === state) && !final.some((ending) => ending === state)) return undefined
    return {
      allowed: false,
      reason: (_t, locale) => {
        const words = wordsOf(locale)
        const current = stateLabel(state, locale)
        if (final.some((ending) => ending === state)) return words.final(current)
        const from = format(localeOr(locale).code).list(
          def.from.map((entry) => stateLabel(entry, locale)),
          ListJoin.or,
        )
        return words.notFrom(transitionAction(name).in(locale).label, from, current)
      },
    }
  }

  const made = new Map<string, Action<T, unknown, unknown>>()

  function transitionAction(name: string): Action<T, unknown, unknown> {
    const known = made.get(name)
    if (known) return known
    const def: TransitionDef<T, V, unknown> = declared[name]!
    const run = runOf(def)
    const own = def.label
    const label: ActionText<T> =
      own === undefined
        ? (_row, locale) =>
            lookup(locale, `resources.${resource.key}.actions.${name}`) ??
            wordsOf(locale).to(stateLabel(def.to, locale))
        : isFunction(own)
          ? (_row, locale) => resolveText(own, locale)
          : own
    const opensDialog = def.input !== undefined || (def.confirm !== undefined && def.confirm !== false)
    const request = requestOf(def)
    const action = defineTransitionAction<T, unknown, unknown>(
      {
        id: `${resource.key}.${name}`,
        label,
        ...(def.description === undefined ? {} : { description: def.description }),
        resource,
        request,
        scope: def.scope ?? ActionScope.row,
        ...(def.input === undefined ? {} : { input: def.input }),
        ...(def.fields === undefined ? {} : { fields: def.fields }),
        ...(def.defaults === undefined ? {} : { defaults: def.defaults }),
        ...(def.confirm === undefined ? {} : { confirm: def.confirm }),
        ...(def.requires === undefined ? {} : { requires: def.requires }),
        ...(def.capabilities === undefined ? {} : { capabilities: def.capabilities }),
        can: (row, session) => {
          if (row === undefined) return true
          const answers = [def.when, options.when].map((rule) => rule?.(row, session) ?? true)
          return stateRefusal(name, def, row) ?? answers.find((answer) => answer !== true) ?? true
        },
        // Spec: the state the row would leave is what offers the dialog, so it changes once the dialog is done.
        ...(opensDialog ? {} : { optimistic: (row) => ({ ...row, [field]: def.to }) }),
        ...(def.invalidates === undefined ? {} : { invalidates: def.invalidates }),
        ...(def.success === undefined ? {} : { success: def.success }),
        ...(def.shortcut === undefined ? {} : { shortcut: def.shortcut }),
        idempotency: def.idempotency ?? (def.run || request ? Idempotency.none : Idempotency.idempotent),
      },
      async (target, input, context) => {
        const rows =
          target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
        const results = await Promise.all(rows.map((row) => run(row, input, context)))
        return results.length === 1 ? results[0] : results
      },
    )
    made.set(name, action)
    return action
  }

  const actions = Object.fromEntries(names.map((name) => [name, transitionAction(name)]))

  function reaching(row: T, to: string) {
    const state = stateOf(row)
    return names.filter((name) => {
      const def = declared[name]!
      return def.to === to && def.from.some((from) => from === state)
    })
  }

  function moveRefusal(row: T, to: string, locale: Locale | undefined): Refusal | undefined {
    const words = wordsOf(locale)
    const state = stateOf(row) ?? ""
    const current = stateLabel(state, locale)
    if (!states.is(to)) return refuse(words.unknown(to))
    if (to === state) return refuse(words.same(current))
    if (final.some((ending) => ending === state)) return refuse(words.final(current))
    if (reaching(row, to).length === 0) return refuse(words.noPath(current, stateLabel(to, locale)))
    return undefined
  }

  function checkMove(row: T, to: string, context: CheckContext, locale: Locale | undefined): Allowed {
    const refused = moveRefusal(row, to, locale)
    if (refused) return refused
    const answers = reaching(row, to).map((name) =>
      transitionAction(name).in(locale).check({ kind: ActionTargetKind.row, row }, context),
    )
    return answers.find((answer) => answer === true) ?? firstRefusal(...answers)
  }

  const moveId = `${resource.key}.set${capitalized(field)}`
  const moveSchema: StandardSchema<unknown, MoveInput> = {
    "~standard": {
      version: 1,
      vendor: "app-sdk",
      validate: (value) =>
        isRecord(value) && isString(value.to)
          ? { value: { ...value, to: value.to } }
          : { issues: [{ message: IssueCode.required, path: ["to"] }] },
    },
  }

  const moves = new WeakMap<Locale, Action<T, MoveInput, unknown>>()
  let unworded: Action<T, MoveInput, unknown> | undefined

  function moveFor(locale: Locale | undefined): Action<T, MoveInput, unknown> {
    const known = locale ? moves.get(locale) : unworded
    if (known) return known
    const action = defineTransitionAction<T, MoveInput, unknown>(
      {
        id: moveId,
        label: (_t, given) =>
          lookup(given, `resources.${resource.key}.actions.set${capitalized(field)}`) ?? wordsOf(given).change,
        resource,
        input: moveSchema,
        requires: false,
        can: (row) => {
          if (row === undefined) return true
          const state = stateOf(row) ?? ""
          if (!final.some((ending) => ending === state)) return true
          return { allowed: false, reason: (_t, given) => wordsOf(given).final(stateLabel(state, given)) }
        },
        request: names.every((name) => requestOf(declared[name]!) !== undefined) ? requestPerTarget : undefined,
        optimistic: (row, input) => (states.is(input.to) ? { ...row, [field]: input.to } : row),
      },
      async (target, input, context) => {
        const rows =
          target.kind === ActionTargetKind.row ? [target.row] : target.kind === ActionTargetKind.rows ? target.rows : []
        const results = await Promise.all(
          rows.map(async (row) => {
            const allowed = checkMove(row, input.to, { session: context.session }, locale)
            if (isRefusal(allowed)) throw unavailableError(moveId, allowed.reason)
            const name = reaching(row, input.to).find(
              (entry) =>
                transitionAction(entry).check({ kind: ActionTargetKind.row, row }, { session: context.session }) ===
                true,
            )!
            const def: TransitionDef<T, V, unknown> = declared[name]!
            return runOf(def)(row, await parsed(def.input, inputRest(input)), context)
          }),
        )
        return results.length === 1 ? results[0] : results
      },
    )
    const localizedMove = extendFollowing(action.in(locale), { in: moveFor })
    if (locale) moves.set(locale, localizedMove)
    else unworded = localizedMove
    return localizedMove
  }

  const localized = new WeakMap<Locale, Workflow<T, V, Inputs>>()

  function make(locale: Locale | undefined): Workflow<T, V, Inputs> {
    const local = states.in(locale)
    const stepOf = (row: T, name: string, context: CheckContext | undefined): WorkflowStep<T> => {
      const def = declared[name]!
      const action = transitionAction(name).in(locale)
      const allowed = action.check({ kind: ActionTargetKind.row, row }, context)
      return {
        id: name,
        action,
        to: def.to,
        label: action.label,
        toLabel: local.label(def.to),
        tone: local.tone(def.to),
        allowed,
        reason: refusalReason(allowed),
        destructive: action.destructive,
        asks: def.input !== undefined,
      }
    }
    const steps = (row: T, context?: CheckContext): WorkflowStep<T>[] => {
      const state = stateOf(row)
      if (final.some((ending) => ending === state)) return []
      return names
        .filter((name) => declared[name]!.from.some((from) => from === state))
        .map((name) => stepOf(row, name, context))
    }
    return {
      options,
      resource,
      field,
      states: local,
      final,
      locale,
      in: (next) => {
        if (!next) return definition
        const known = localized.get(next)
        if (known) return known
        const fresh = make(next)
        localized.set(next, fresh)
        return fresh
      },
      // Workaround: built from `Object.keys(transitions)`, so it has every transition with its input.
      actions: assumeType<Workflow<T, V, Inputs>["actions"]>(
        Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, action.in(locale)])),
      ),
      move: moveFor(locale),
      all: () => [...names.map((name) => transitionAction(name).in(locale)), moveFor(locale)],
      stateOf,
      is: (row, state) => stateOf(row) === state,
      label: (row) => local.label(stateOf(row) ?? ""),
      tone: (row) => local.tone(stateOf(row) ?? ""),
      steps,
      stepTo: (row, to, context) => {
        const reached = steps(row, context).filter((step) => step.to === to)
        return reached.find((step) => step.allowed === true) ?? reached[0]
      },
      checkMove: (row, to, context = {}) => checkMove(row, to, context, locale),
    }
  }

  const definition = make(undefined)
  return definition
}
