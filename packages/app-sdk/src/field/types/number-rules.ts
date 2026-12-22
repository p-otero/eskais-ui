import { JsonType } from "../../core/constants.ts"
import { isNumber } from "../../core/guards.ts"
import { invalid, issue, say, type Issue, type Path } from "../field-issues.ts"
import type { Json, TypeRules } from "../field-rules.ts"
import { saidOf, type FieldSaid } from "../field-said.ts"

function isMultiple(value: number, of: number) {
  const times = value / of
  return Math.abs(times - Math.round(times)) < 1e-9
}

/** What's wrong with a number: whole, within `min` and `max`, a multiple of `step`. Money checks the same. */
export function numberIssues({ integer, min, max, step }: FieldSaid, value: unknown, path: Path): Issue[] {
  if (!isNumber(value) || !Number.isFinite(value)) return invalid(path)
  if (integer === true && !Number.isInteger(value))
    return [issue(path, "decimals", say("decimals", { max: 0 }), { maximum: 0 })]
  if (isNumber(min) && value < min) return [issue(path, "too_small", say("min", { min }), { minimum: min })]
  if (isNumber(max) && value > max) return [issue(path, "too_big", say("max", { max }), { maximum: max })]
  if (step !== undefined && step > 0 && !isMultiple(value, step))
    return [issue(path, "not_multiple_of", say("multipleOf", { multipleOf: step }), { divisor: step })]
  return []
}

/** A number as JSON Schema, whole or not. */
export function numberJson({ min, max, step }: FieldSaid, whole: boolean): Json {
  return {
    type: whole ? JsonType.integer : JsonType.number,
    minimum: isNumber(min) ? min : undefined,
    maximum: isNumber(max) ? max : undefined,
    multipleOf: step,
  }
}

export const numberRules: TypeRules = {
  issues: (field, value, path) => numberIssues(saidOf(field), value, path),
  json: (field) => numberJson(saidOf(field), saidOf(field).integer === true),
}
