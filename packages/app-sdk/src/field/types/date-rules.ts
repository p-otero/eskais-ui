import { JsonFormat } from "../../core/constants.ts"
import { isString } from "../../core/guards.ts"
import { plainDate } from "../../i18n/plain-date.ts"
import { invalid, issue, say, shaped, type Issue, type Path } from "../field-issues.ts"
import { stringJson, type TypeRules } from "../field-rules.ts"
import { saidOf } from "../field-said.ts"
import type { AnyField } from "../field.ts"

const timeShape = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?$/u

function rangeIssues(
  field: AnyField,
  value: unknown,
  path: Path,
  read: (value: unknown) => string | number | undefined,
): Issue[] {
  const { min, max } = saidOf(field)
  const own = read(value)
  if (own === undefined || Number.isNaN(own)) return invalid(path)
  const [first, last] = [read(min), read(max)]
  if (first !== undefined && own < first) return [issue(path, "too_small", say("min", { min }), { minimum: min })]
  if (last !== undefined && own > last) return [issue(path, "too_big", say("max", { max }), { maximum: max })]
  return []
}

const shapedDate = (value: unknown) => (plainDate.is(value) ? value : undefined)
const instantOf = (value: unknown) => (isString(value) ? Date.parse(value) : Number.NaN)

export const dateRules: TypeRules = {
  // Spec: a record's date may come as an instant; a body sends the day.
  issues: (field, value, path, stage) =>
    rangeIssues(field, value, path, stage === undefined ? plainDate.parse : shapedDate),
  json: () => ({ ...stringJson, format: JsonFormat.date }),
}

export const datetimeRules: TypeRules = {
  issues: (field, value, path) =>
    rangeIssues(field, value, path, (raw) => (raw === undefined ? undefined : instantOf(raw))),
  json: () => ({ ...stringJson, format: JsonFormat.dateTime }),
}

export const timeRules: TypeRules = {
  issues: (field, value, path) => rangeIssues(field, value, path, shaped(timeShape)),
  json: () => ({ ...stringJson, format: JsonFormat.time }),
}
