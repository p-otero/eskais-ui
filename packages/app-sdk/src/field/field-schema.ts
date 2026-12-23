import { assumeType } from "../core/assume.ts"
import { JsonType } from "../core/constants.ts"
import { isNumber, isRecord } from "../core/guards.ts"
import { ruleIssue } from "../forms/field-checks.ts"
import { resolveText } from "../i18n/locale.ts"
import type { StandardIssue, StandardResult, StandardSchema } from "../resource/standard-schema.ts"
import { FieldType, Loaded, Stage } from "./field-constants.ts"
import { invalid, issue, missing, say, type Issue, type Path } from "./field-issues.ts"
import { fieldsJson, isPromised, isSent, jsonOf, type HiddenRules } from "./field-json.ts"
import { rulesOf } from "./field-rules.ts"
import { holdsList, inputKeyOf, isData, saidOf } from "./field-said.ts"
import type { FieldsRow } from "./field-types.ts"
import type { AnyField, Fields } from "./field.ts"

type Values = Record<string, unknown>
type Checked = { value: unknown; issues: readonly StandardIssue[] }

const isEmpty = (value: unknown) =>
  value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)

const valueIssues = (field: AnyField, value: unknown, path: Path, stage: Stage | undefined): Issue[] =>
  rulesOf(field.type)?.issues?.(field, value, path, stage) ?? []

const under = (path: Path, issues: readonly StandardIssue[]): StandardIssue[] =>
  issues.map((each) => ({ ...each, path: [...path, ...(each.path ?? [])] }))

const childrenOf = (field: AnyField) =>
  field.type === FieldType.lines || field.type === FieldType.group ? (saidOf(field).fields ?? {}) : undefined

async function settled(checks: readonly (Checked | Promise<Checked>)[], join: (all: readonly Checked[]) => Checked) {
  return join(await Promise.all(checks.map((check) => Promise.resolve(check))))
}

function joined(
  checks: readonly (Checked | Promise<Checked>)[],
  join: (all: readonly Checked[]) => Checked,
): Checked | Promise<Checked> {
  const ready = checks.filter((check): check is Checked => !(check instanceof Promise))
  return ready.length === checks.length ? join(ready) : settled(checks, join)
}

function ownChecks(field: AnyField, value: unknown, path: Path, stage: Stage | undefined): Checked | Promise<Checked> {
  const { schema, carries, validate } = saidOf(field)
  const own = schema ?? (stage === undefined ? carries : undefined)
  const rule = (checked: unknown): Checked => {
    const found = stage === undefined ? undefined : validate?.(checked)
    const message = found === undefined || found === false ? "" : resolveText(found)
    return { value: checked, issues: message === "" ? [] : [ruleIssue(path, message)] }
  }
  if (own === undefined) return rule(value)
  const settle = (result: StandardResult<unknown>): Checked =>
    result.issues === undefined ? rule(result.value) : { value, issues: under(path, result.issues) }
  const result = own["~standard"].validate(value)
  return result instanceof Promise ? result.then(settle) : settle(result)
}

function listChecks(
  values: readonly unknown[],
  path: Path,
  check: (value: unknown, path: Path) => Checked | Promise<Checked>,
) {
  return joined(
    [...values].map((value, index) => check(value, [...path, index])),
    (all) => ({ value: all.map((each) => each.value), issues: all.flatMap((each) => each.issues) }),
  )
}

function countIssues(field: AnyField, count: number, path: Path): Issue[] {
  const { min, max } = saidOf(field)
  if (isNumber(min) && count < min)
    return [issue(path, "too_small", say("minItems", { min }), { origin: JsonType.array, minimum: min })]
  if (isNumber(max) && count > max)
    return [issue(path, "too_big", say("maxItems", { max }), { origin: JsonType.array, maximum: max })]
  return []
}

function emptyChecks(
  field: AnyField,
  value: unknown,
  path: Path,
  { stage, isAsked }: { stage: Stage | undefined; isAsked: boolean },
): Checked {
  const { nullable, loaded, validate } = saidOf(field)
  const passed: Checked = { value, issues: [] }
  if (stage === undefined) {
    const isLeftOut = value === undefined && loaded === Loaded.detail
    const isAllowed = value === "" || Array.isArray(value) || (value === null && nullable === true) || isLeftOut
    return isAllowed ? passed : { value, issues: missing(path) }
  }
  // Spec: an empty list is a value; only its `min` asks for one.
  if (Array.isArray(value)) return { value, issues: countIssues(field, 0, path) }
  const isUnsent = value === undefined && stage === Stage.update
  if (!isAsked || isUnsent) return passed
  const own = value === "" ? validate?.(value) : undefined
  const message = own === undefined || own === false ? "" : resolveText(own)
  return { value, issues: message === "" ? missing(path) : [ruleIssue(path, message)] }
}

function fieldChecks(
  field: AnyField,
  value: unknown,
  path: Path,
  { stage, isAsked }: { stage: Stage | undefined; isAsked: boolean },
): Checked | Promise<Checked> {
  if (isData(field)) return ownChecks(field, value, path, stage)
  if (isEmpty(value)) return emptyChecks(field, value, path, { stage, isAsked })
  const children = childrenOf(field)
  const childStage = stage === undefined ? undefined : Stage.create
  const one = (entry: unknown, at: Path): Checked | Promise<Checked> => {
    if (children !== undefined)
      return isRecord(entry)
        ? objectChecks(children, entry, at, { stage: childStage, hidden: saidOf(field).hidden })
        : { value: entry, issues: invalid(at) }
    return { value: entry, issues: valueIssues(field, entry, at, stage) }
  }
  const isList = holdsList(field)
  if (isList && !Array.isArray(value)) return { value, issues: invalid(path) }
  const counted = stage !== undefined && Array.isArray(value) && isList ? countIssues(field, value.length, path) : []
  if (counted.length > 0) return { value, issues: counted }
  const parts = Array.isArray(value) && isList ? listChecks(value, path, one) : one(value, path)
  const then = (checked: Checked) =>
    checked.issues.length > 0 ? checked : ownChecks(field, checked.value, path, stage)
  return parts instanceof Promise ? parts.then(then) : then(parts)
}

/** Spec: the keys no field names pass as they are, in a record and in a body: a scope's parent, an idempotency key. */
function objectChecks(
  fields: Fields,
  values: Values,
  path: Path,
  { stage, hidden }: { stage: Stage | undefined; hidden: HiddenRules | undefined },
): Checked | Promise<Checked> {
  const shown = Object.entries(fields).flatMap(([key, field]) =>
    isSent(field, stage)
      ? [{ key: stage === undefined ? key : inputKeyOf(key, field), field, isAsked: isPromised(key, field, hidden) }]
      : [],
  )
  return joined(
    shown.map(({ key, field, isAsked }) => fieldChecks(field, values[key], [...path, key], { stage, isAsked })),
    (all) => ({
      value: {
        ...values,
        ...Object.fromEntries(
          shown.flatMap(({ key }, index) =>
            key in values || all[index]?.value !== undefined ? [[key, all[index]?.value]] : [],
          ),
        ),
      },
      issues: all.flatMap((each) => each.issues),
    }),
  )
}

const resultOf = ({ value, issues }: Checked): StandardResult<Values> =>
  issues.length > 0 ? { issues } : { value: isRecord(value) ? value : {} }

function schemaFrom(fields: Fields, stage: Stage | undefined, hidden?: HiddenRules): StandardSchema<unknown, Values> {
  const json = () => fieldsJson(fields, stage, hidden)
  const standard = {
    version: 1 as const,
    vendor: "app-sdk",
    validate(value: unknown) {
      if (!isRecord(value)) return { issues: invalid([]) }
      const checked = objectChecks(fields, value, [], { stage, hidden })
      return checked instanceof Promise ? checked.then(resultOf) : resultOf(checked)
    },
    jsonSchema: { input: json, output: json },
  }
  return { "~standard": standard }
}

/** The record its backend answers, from its fields: `memoryService(recordSchema(fields))`, before the resource exists. */
export function recordSchema<const Fs extends Fields>(fields: Fs): StandardSchema<unknown, FieldsRow<Fs>> {
  // Workaround: the record is the one its fields say by type; here they're any.
  return assumeType<StandardSchema<unknown, FieldsRow<Fs>>>(schemaFrom(fields, undefined))
}

/**
 * What a create or an edit sends, from its fields: what's required is there, each value within its field's limits, its
 * own `schema` and `validate`. A relation goes under its `input`. An action's input is a create's. A field with a rule
 * in `hidden` is optional: whoever sends the body asks for it while it shows.
 */
export function bodySchema(fields: Fields, stage: Stage, hidden?: HiddenRules): StandardSchema<unknown, Values> {
  return schemaFrom(fields, stage, hidden)
}

/** `bodySchema` for an action's input or settings, whose value keeps only what the fields name. */
export function inputSchema(fields: Fields, stage: Stage, hidden?: HiddenRules): StandardSchema<unknown, Values> {
  const { "~standard": standard } = bodySchema(fields, stage, hidden)
  const named = new Set(
    Object.entries(fields).flatMap(([key, field]) => (isSent(field, stage) ? [inputKeyOf(key, field)] : [])),
  )
  const only = (result: StandardResult<Values>): StandardResult<Values> =>
    result.issues === undefined
      ? { value: Object.fromEntries(Object.entries(result.value).filter(([key]) => named.has(key))) }
      : result
  return {
    "~standard": {
      ...standard,
      validate(value: unknown) {
        const result = standard.validate(value)
        return result instanceof Promise ? result.then(only) : only(result)
      },
    },
  }
}

const settle = ({ value, issues }: Checked): StandardResult<unknown> => (issues.length > 0 ? { issues } : { value })

/** One field's value as a schema of its own, as `data` takes from the app's library. */
export function valueSchema(field: AnyField): StandardSchema<unknown, unknown> {
  const json = () => jsonOf(field, undefined)
  const standard = {
    version: 1 as const,
    vendor: "app-sdk",
    validate(value: unknown) {
      const checked = fieldChecks(field, value, [], { stage: undefined, isAsked: false })
      return checked instanceof Promise ? checked.then(settle) : settle(checked)
    },
    jsonSchema: { input: json, output: json },
  }
  return { "~standard": standard }
}
