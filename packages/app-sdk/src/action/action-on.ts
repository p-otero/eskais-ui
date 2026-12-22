import { assumeType } from "../core/assume.ts"
import { TargetKind } from "../core/constants.ts"
import { isRecord } from "../core/guards.ts"
import type { ActionTarget } from "./action.ts"

/** Every row a list's filter and search match, but the ones taken out: `view.selection.on(rows)` with all selected. */
export type SelectedQuery = Extract<ActionTarget<never>, { kind: typeof TargetKind.query }>

/**
 * What a hook, a block or a run acts on: a row, rows, or `view.selection.on(rows)`; nothing for a global action or a
 * header button.
 */
export type ActionOn<T> = T | readonly T[] | SelectedQuery | undefined

const isList = <T>(value: T | readonly T[]): value is readonly T[] => Array.isArray(value)

/** Nothing to act on: a global action's target. */
export const noTarget = { kind: TargetKind.none } as const

/** Whether `value` is a list's selection of every match. */
export const isSelectedQuery = (value: unknown): value is SelectedQuery =>
  isRecord(value) && value.kind === TargetKind.query && Array.isArray(value.except)

const wrapped = (value: unknown) =>
  isRecord(value) &&
  ((value.kind === TargetKind.row && "row" in value) ||
    (value.kind === TargetKind.rows && "rows" in value) ||
    (value.kind === TargetKind.none && Object.keys(value).length === 1))

/** The target an action runs on for `on`: for a part of your own that asks `confirmFor`, `visibleFor` or `countOf`. */
export function actionTargetOf<T>(on: ActionOn<T>): ActionTarget<T> {
  if (on === undefined || on === null) return { kind: TargetKind.none }
  if (isSelectedQuery(on)) return on
  if (wrapped(on))
    throw new TypeError("`on` takes the row, the rows or a list's selection itself: `on: order`, not `{ kind, row }`.")
  return isList(on) ? { kind: TargetKind.rows, rows: on } : { kind: TargetKind.row, row: on }
}

/** What a run acts on: its own target, or the rows a run names instead, which are this action's. */
export function onTarget<T>(target: ActionTarget<T>, on: ActionOn<unknown>): ActionTarget<T> {
  // Workaround: rows a run names come back untyped from a bulk result's failures, for a retry; they're this action's.
  return on === undefined ? target : assumeType<ActionTarget<T>>(actionTargetOf(on))
}

/** `on` for a target an action's controller holds. */
export function onOfTarget<T>(target: ActionTarget<T>): ActionOn<T> {
  switch (target.kind) {
    case TargetKind.none:
      return undefined
    case TargetKind.row:
      return target.row
    case TargetKind.rows:
      return target.rows
    default:
      return target
  }
}

/** A controller's options with what it acts on as `on`, as the hooks take it. */
export type WithOn<O, T> = Omit<O, "target"> & { on?: ActionOn<T> }

/** The options a controller holds, with `on` read as its target. */
export function withTarget<T, O extends { on?: ActionOn<T> }>(
  options: O,
): Omit<O, "on"> & { target?: ActionTarget<T> } {
  const { on, ...rest } = options
  return on === undefined ? rest : { ...rest, target: actionTargetOf(on) }
}

/** The row a target holds: `undefined` for rows, a query or none. */
export function rowOfTarget<T>(target: ActionTarget<T>): T | undefined {
  return target.kind === TargetKind.row ? target.row : undefined
}
