import { TargetKind, ValueType } from "../core/constants.ts"
import { isRecord } from "../core/guards.ts"
import type { AnyResource } from "../resource/resource.ts"
import type { ActionTarget } from "./action.ts"

/** One text per value, the same before and after a store keeps it as JSON: sorted keys, no `undefined` ones. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`
  if (value instanceof Date) return JSON.stringify(value)
  if (typeof Blob === ValueType.function && value instanceof Blob)
    return stable([value.type, value.size, "name" in value ? value.name : null])
  if (isRecord(value))
    return `{${Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .toSorted()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(",")}}`
  return JSON.stringify(value) ?? "null"
}

export function rowsOf(target: ActionTarget<unknown>): readonly unknown[] {
  if (target.kind === TargetKind.row) return [target.row]
  if (target.kind === TargetKind.rows) return target.rows
  return []
}

export function idsOf(target: ActionTarget<unknown>, resource: AnyResource | undefined): string[] {
  if (!resource) return []
  return rowsOf(target).map((row) => resource.idKey(resource.idOf(row)))
}
