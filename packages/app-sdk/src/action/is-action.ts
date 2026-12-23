import { isFunction, isRecord, isString } from "../core/guards.ts"
import type { AnyAction } from "./action.ts"

// Perf: apart from `action.ts`, so an app without actions, or a list that offers none, loads without what runs them.
export function isAction(value: unknown): value is AnyAction {
  return isRecord(value) && isString(value.id) && isFunction(value.parseInput) && isString(value.scope)
}

export function actionsOf(resource: { actions(): readonly unknown[] }): AnyAction[] {
  return resource.actions().filter(isAction)
}
