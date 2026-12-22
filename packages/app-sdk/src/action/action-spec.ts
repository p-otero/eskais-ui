import { assumeType } from "../core/assume.ts"
import { ActionScope, ServiceErrorKind, TargetKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import type { Fields } from "../field/field.ts"
import type { CanAnswer } from "../permissions/permissions.ts"
import type { AnyResource } from "../resource/resource.ts"
import type { StandardSchema } from "../resource/standard-schema.ts"
import type { ActionTarget } from "./action.ts"
import { inputSpec } from "./action-input.ts"
import type {
  ActionDefaults,
  ActionOptions,
  ActionSpec,
  AnyActionCheck,
  AnyActionHidden,
  InputOf,
  RunScope,
  ScopedWork,
} from "./action-options.ts"
import { requestResource, targetRows } from "./action-runners.ts"
import { requestSender } from "./request-sender.ts"

export function scopeOf(scope: unknown, hasResource: boolean, id: string): ActionScope {
  if (scope === undefined) return hasResource ? ActionScope.row : ActionScope.global
  if (isString(scope) && isOneOf(valuesOf(ActionScope), scope)) return scope
  throw new TypeError(
    `"${id}": \`scope\` is \`ActionScope.row\` or \`ActionScope.global\`; an action on a selection is \`defineBulkAction\`.`,
  )
}

export function workOf<T, I, R, E extends string | number>(options: ActionSpec<T, I, R, E>) {
  const { request } = options
  if (request === undefined) return options.run
  const resource = requestResource(options)
  return async (target: ActionTarget<T>, input: I, context: CallContext): Promise<R> =>
    // Workaround: without `returns` the answer is what the backend sent, typed by the action's `R`.
    assumeType<R>(await requestSender(options.id)(resource, request, target, input, context))
}

// Spec: `run` and `undo` take nothing, the row or the rows before the input, as the scope says.
function argsOf<T>(scope: ActionScope, bulk: boolean, target: ActionTarget<T>): readonly unknown[] {
  if (scope === ActionScope.global) return []
  if (bulk) return [targetRows(target)]
  return target.kind === TargetKind.row ? [target.row] : []
}

export async function listedRows<T>(resource: AnyResource | undefined, target: ActionTarget<T>, context: CallContext) {
  if (target.kind !== TargetKind.query) return target
  if (resource === undefined) throw new TypeError("A list's selection of every match needs the action's resource.")
  const except = new Set(target.except.map((id) => resource.idKey(id)))
  // Perf: reading every match of a list loads with the first action run on one, not with every action.
  const { listAll } = await import("../resource/list-all.ts")
  const read = await listAll<T, unknown, Record<string, unknown>>(resource, context, {
    filter: isRecord(target.filter) ? target.filter : {},
    ...(target.search === undefined ? {} : { search: target.search }),
  })
  if (read.truncated)
    throw new ServiceFailure(serviceError(ServiceErrorKind.validation, "Too many rows match: narrow the selection."))
  const rows = read.rows.filter((row) => !except.has(resource.idKey(resource.idOf(row))))
  return { kind: TargetKind.rows, rows } as const
}

type Asked<T> = {
  readonly input?: unknown
  readonly check?: AnyActionCheck | undefined
  readonly hidden?: AnyActionHidden | undefined
  readonly defaults?: ActionDefaults<T> | undefined
}

/** What an action asks, as the package keeps it. */
export function askedSpec<T, In, H extends PropertyKey = never>(
  id: string,
  { input, check, hidden, defaults }: Asked<T>,
): Pick<ActionSpec<T, InputOf<In, H>, unknown>, "input" | "inputFields" | "check" | "hidden" | "defaults"> {
  return {
    // Workaround: `In` is `void` without an `input`, so its fields' own type can't say what they check.
    ...assumeType<{ input?: StandardSchema<unknown, InputOf<In, H>>; inputFields?: Fields }>(
      inputSpec(id, input, hidden),
    ),
    ...(check === undefined ? {} : { check }),
    ...(hidden === undefined ? {} : { hidden }),
    ...(defaults === undefined ? {} : { defaults }),
  }
}

export function specOf<T, In, R, E extends string | number, S extends RunScope, H extends PropertyKey>(
  resource: AnyResource | undefined,
  options: ActionOptions<T, In, R, E, S, H>,
  hasRows: boolean,
  bulk = false,
): ActionSpec<T, InputOf<In, H>, R, E> {
  const scope = bulk ? ActionScope.row : scopeOf(options.scope, hasRows, options.id)
  const { run, undo, can, input: asked, check, hidden, defaults, ...rest } = options
  const own: ScopedWork<Promise<R>> | undefined = run
  const undoing: ScopedWork<Promise<void>> | undefined = undo
  const asking: ScopedWork<CanAnswer> | undefined = can
  return {
    ...rest,
    ...askedSpec<T, In, H>(options.id, { input: asked, check, hidden, defaults }),
    resource,
    scope,
    bulk,
    run: async (target, input, context) => {
      if (own === undefined) throw new TypeError(`"${options.id}" sends its \`request\`.`)
      const listed = await listedRows(resource, target, context)
      return own(...argsOf(scope, bulk, listed), input, context)
    },
    ...(undoing === undefined
      ? {}
      : { undo: (target, result, context) => undoing(...argsOf(scope, bulk, target), result, context) }),
    ...(asking === undefined ? {} : { can: (context) => asking(context) }),
  }
}
