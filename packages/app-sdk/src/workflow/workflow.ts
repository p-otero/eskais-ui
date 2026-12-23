import { checkAction, defineTransitionAction, type Action } from "../action/action.ts"
import type { ActionText } from "../action/action-options.ts"
import { askedSpec } from "../action/action-spec.ts"
import { refuseProblems } from "../action/action-input.ts"
import { requestPerTarget, sendRequest, type ActionRequest } from "../action/action-request.ts"
import { assumeType } from "../core/assume.ts"
import { ActionScope, TargetKind, Idempotency, ServiceErrorKind } from "../core/constants.ts"
import type { CallContext, CheckContext } from "../core/contracts.ts"
import { extendFollowing, localeOr } from "../i18n/current-locale.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import {
  combine,
  type Decision,
  deniedDecision,
  type DeniedDecision,
  isAllowed,
  reasonOf,
  unavailableError,
} from "../core/decision.ts"
import type { WorkflowLabels } from "../core/workflow-labels.ts"
import { saidOf, valuesIn } from "../field/field-said.ts"
import { format, ListJoin } from "../i18n/fmt.ts"
import { workflowLabelsOf } from "../i18n/workflow-messages.ts"
import { IssueCode } from "../i18n/messages.ts"
import { lookup, resolveText, type Locale, type TextRefusal } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import { isValidationFailure, issuePath, validate, type StandardSchema } from "../resource/schema.ts"
import type { Values } from "../values/values.ts"
import { writesOf } from "../core/service-writes.ts"
import type {
  TransitionDef,
  TransitionInputs,
  TransitionShapes,
  Transitions,
  ReadShapes,
  WorkflowOptions,
  MoveInput,
  WorkflowStep,
  Workflow,
} from "./workflow-types.ts"

function statesOf<V extends string>(resource: AnyResource, field: string): Values<V> {
  const own = resource.fields[field]
  const values = own === undefined ? undefined : valuesIn(saidOf(own))
  if (values === undefined)
    throw new TypeError(
      `The workflow's field "${field}" isn't a \`choice\` of a \`defineValues\`: declare it so, or pass its \`states\`.`,
    )
  // Workaround: the field's values are its type's, which `fields` read by name can't say.
  return assumeType<Values<V>>(values)
}

const capitalized = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`

const wordsOf = (locale: Locale | undefined): WorkflowLabels => workflowLabelsOf(localeOr(locale))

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
export function defineWorkflow<
  T,
  Id,
  F,
  const Field extends keyof T & string,
  V extends string = Extract<T[Field], string>,
  Inputs extends TransitionInputs = Readonly<Record<V, void>>,
  Shapes extends TransitionShapes = Readonly<Record<never, never>>,
  const H extends PropertyKey = never,
>(
  options: WorkflowOptions<T, Id, F, V, Inputs, Field, Shapes, H> & {
    readonly transitions?: ReadShapes<Shapes, H>
  },
): Workflow<T, V, Inputs, Shapes, H> {
  const { resource, field } = options
  const states = options.states ?? statesOf<V>(resource, field)
  const final: readonly V[] = options.final ?? []
  const declared: Transitions<T, V, TransitionInputs> = options.transitions ?? freeTransitions<T, V>(states.list)
  // Workaround: the keys of `transitions`, or without it the states, which is what `Inputs`' default names.
  const names = assumeType<(keyof Inputs & string)[]>(Object.keys(declared))
  const stateOf = (row: T): V | undefined => states.parse(isRecord(row) ? row[field] : undefined)
  const stateLabel = (state: string, locale: Locale | undefined) => states.in(locale).ownLabel(state) ?? state

  const owner: AnyResource = resource
  const write = (row: T, to: V, input: unknown, context: CallContext): Promise<unknown> =>
    writesOf(owner.service).update(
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
      if (request) return sendRequest(owner, request, { kind: TargetKind.row, row }, input, context)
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
        scope: ActionScope.row,
        bulk: def.bulk === true,
        ...askedSpec<T, unknown>(`${resource.key}.${name}`, def),
        ...(def.confirm === undefined ? {} : { confirm: def.confirm }),
        can: ({ has, user, row }) => {
          if (row === undefined) return true
          return stateRefusal(name, def, row) ?? def.can?.({ has, user, row }) ?? true
        },
        // Spec: the state the row would leave is what offers the dialog, so it changes once the dialog is done.
        ...(opensDialog ? {} : { optimistic: (row) => ({ ...row, [field]: def.to }) }),
        ...(def.invalidates === undefined ? {} : { invalidates: def.invalidates }),
        ...(def.success === undefined ? {} : { success: def.success }),
        ...(def.shortcut === undefined ? {} : { shortcut: def.shortcut }),
        idempotency: def.idempotency ?? (def.run || request ? Idempotency.none : Idempotency.idempotent),
      },
      async (target, input, context) => {
        const rows = target.kind === TargetKind.row ? [target.row] : target.kind === TargetKind.rows ? target.rows : []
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

  function moveRefusal(row: T, to: string, locale: Locale | undefined): DeniedDecision | undefined {
    const words = wordsOf(locale)
    const state = stateOf(row) ?? ""
    const current = stateLabel(state, locale)
    if (!states.is(to)) return deniedDecision(words.unknown(to))
    if (to === state) return deniedDecision(words.same(current))
    if (final.some((ending) => ending === state)) return deniedDecision(words.final(current))
    if (reaching(row, to).length === 0) return deniedDecision(words.noPath(current, stateLabel(to, locale)))
    return undefined
  }

  // Spec: `can` blocks: the move runs the first transition that reaches `to` from the row's state and passes its guard.
  function transitionTo(row: T, to: string, context: CheckContext, locale: Locale | undefined): string {
    const allowed = checkMove(row, to, context, locale)
    if (!isAllowed(allowed)) throw unavailableError(moveId, allowed.reason)
    return reaching(row, to).find((name) =>
      isAllowed(checkAction(transitionAction(name).in(locale), { kind: TargetKind.row, row }, context)),
    )!
  }

  function checkMove(row: T, to: string, context: CheckContext, locale: Locale | undefined): Decision {
    const refused = moveRefusal(row, to, locale)
    if (refused) return refused
    const answers = reaching(row, to).map((name) =>
      checkAction(transitionAction(name).in(locale), { kind: TargetKind.row, row }, context),
    )
    return answers.find((answer) => isAllowed(answer)) ?? combine(...answers)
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
        can: ({ row }) => {
          if (row === undefined) return true
          const state = stateOf(row) ?? ""
          if (!final.some((ending) => ending === state)) return true
          return { allowed: false, reason: (_t, given) => wordsOf(given).final(stateLabel(state, given)) }
        },
        request: names.every((name) => requestOf(declared[name]!) !== undefined) ? requestPerTarget : undefined,
        optimistic: (row, input) => (states.is(input.to) ? { ...row, [field]: input.to } : row),
      },
      async (target, input, context) => {
        const rows = target.kind === TargetKind.row ? [target.row] : target.kind === TargetKind.rows ? target.rows : []
        const results = await Promise.all(
          rows.map(async (row) => {
            const name = transitionTo(row, input.to, { session: context.session }, locale)
            const def: TransitionDef<T, V, unknown> = declared[name]!
            const step = transitionAction(name).in(locale)
            const on = { kind: TargetKind.row, row } as const
            const given = await parsed(step.options.input, step.sentInput(inputRest(input), on, context.session))
            refuseProblems(step.problemsOf(given, on, context.session))
            return runOf(def)(row, given, context)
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

  const localized = new WeakMap<Locale, Workflow<T, V, Inputs, Shapes, H>>()

  function make(locale: Locale | undefined): Workflow<T, V, Inputs, Shapes, H> {
    const local = states.in(locale)
    const stepOf = (
      row: T,
      name: keyof Inputs & string,
      context: CheckContext | undefined,
    ): WorkflowStep<T, V, keyof Inputs & string> => {
      const def = declared[name]!
      const action = transitionAction(name).in(locale)
      const allowed = checkAction(action, { kind: TargetKind.row, row }, context)
      return {
        id: name,
        action,
        to: def.to,
        label: action.label,
        toLabel: local.label(def.to),
        tone: local.tone(def.to),
        decision: allowed,
        reason: reasonOf(allowed),
        destructive: action.destructive,
        asks: def.input !== undefined,
      }
    }
    const steps = (row: T, context?: CheckContext): WorkflowStep<T, V, keyof Inputs & string>[] => {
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
      actions: assumeType<Workflow<T, V, Inputs, Shapes, H>["actions"]>(
        Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, action.in(locale)])),
      ),
      move: moveFor(locale),
      all: () => [...names.map((name) => transitionAction(name).in(locale)), moveFor(locale)],
      stateOf,
      is: (row, state) => stateOf(row) === state,
      label: (row) => local.ownLabel(stateOf(row) ?? "") ?? "",
      tone: (row) => local.tone(stateOf(row) ?? ""),
      steps,
      stepTo: (row, to, context) => {
        const reached = steps(row, context).filter((step) => step.to === to)
        return reached.find((step) => isAllowed(step.decision)) ?? reached[0]
      },
      checkMove: (row, to, context = {}) => checkMove(row, to, context, locale),
    }
  }

  const definition = make(undefined)
  return definition
}
