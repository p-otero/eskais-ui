import { FormStage, RelationKind } from "../core/constants.ts"
import { isRecord } from "../core/guards.ts"
import { askedValues, isRuled, type AskedContext, type AskedField } from "../field/asked-values.ts"
import { isTrimmed } from "../field/field-trim.ts"
import { readingTransient, ruleIssue, withoutTransient } from "../forms/field-checks.ts"
import { issuesEn } from "../i18n/catalog-en-parts.ts"
import { ownText } from "../i18n/current-locale.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import { isActive } from "../services/memory-query.ts"
import { fieldValueOf } from "./related.ts"
import type { Resource } from "./resource.ts"
import type { ResolvedField, ResolvedRelation } from "./resource-types.ts"
import type { Session } from "../session/session.ts"
import { amountsSchema, moneyIn, type AmountField, type AmountsSchemaOptions } from "./amounts.ts"
import { issuePath, type StandardIssue, type StandardResult, type StandardSchema } from "./schema.ts"

const english = { issues: issuesEn }

function keep(issues: readonly StandardIssue[], keys: ReadonlySet<string>) {
  return issues.filter((issue) => {
    const path = issuePath(issue)
    return path === "" || keys.has(path) || [...keys].some((key) => path.startsWith(`${key}.`))
  })
}

function settle<Output>(
  result: StandardResult<Output>,
  value: unknown,
  keys: ReadonlySet<string>,
): StandardResult<Record<string, unknown>> {
  if (result.issues === undefined) return { value: isRecord(result.value) ? result.value : {} }
  const issues = keep(result.issues, keys).filter((issue) => issuePath(issue) !== "")
  if (issues.length > 0) return { issues }
  return { value: isRecord(value) ? value : {} }
}

/**
 * Validates only `keys` of a record against the full schema, with its messages; a synchronous schema stays synchronous.
 */
export function fieldsSchema(
  schema: StandardSchema,
  keys: readonly string[],
): StandardSchema<Record<string, unknown>, Record<string, unknown>> {
  const shown = new Set(keys)
  return {
    "~standard": {
      version: 1,
      vendor: "app-sdk",
      validate(value) {
        const result = schema["~standard"].validate(value)
        if (result instanceof Promise) return result.then((settled) => settle(settled, value, shown))
        return settle(result, value, shown)
      },
    },
  }
}

export type FormSchemaOptions = {
  /** The form's fields, when it changes the resource's own. */
  fields?: readonly (AmountField & AskedField & { readonly relation?: ResolvedRelation })[] | undefined
  /** Who fills it, for the rules that hide a field. */
  session?: Session | undefined
} & Omit<AmountsSchemaOptions, "locale">

const anyRecord: StandardSchema<Record<string, unknown>, Record<string, unknown>> = {
  "~standard": { version: 1, vendor: "app-sdk", validate: (value) => ({ value: isRecord(value) ? value : {} }) },
}

// Workaround: a function type takes no narrower parameter, a method does, so a resource's own row type fits: the record a form edits is one of its rows.
type AnyFormCheck = {
  check(
    values: Readonly<Record<string, unknown>>,
    context: { readonly row: unknown },
  ): Readonly<Record<string, Text | undefined>> | undefined
}["check"]

type Settled = StandardResult<Record<string, unknown>>

const savedValues = <T>(fields: readonly ResolvedField<T>[], row: unknown) =>
  row === undefined ? {} : Object.fromEntries(fields.map((field) => [field.key, fieldValueOf(field, row)]))

const isWaiting = (field: AskedField, values: Record<string, unknown>) =>
  field.ruled !== true && field.required && !isActive(values[field.key])

const isUnder = (path: string, keys: readonly string[]) =>
  keys.some((key) => path === key || path.startsWith(`${key}.`))

type AskedSchemaOptions = {
  /** The fields the form asks; every one by default. */
  readonly keys?: readonly string[]
  readonly asked: Pick<AskedContext, "row" | "session" | "record" | "saved">
  /** Whether a save sends the whole record, so a hidden field goes as it was. */
  readonly replaces?: boolean
  readonly labelOf?: (path: string) => string | undefined
  readonly locale: Locale | undefined
}

/** `schema` for a form's values as they're sent, with their rules: a text is trimmed, what's hidden isn't checked nor sent, what shows is asked for. */
export function askedSchema(
  schema: StandardSchema<unknown, unknown>,
  fields: readonly AskedField[],
  { keys = fields.map((field) => field.key), asked, replaces = false, labelOf, locale }: AskedSchemaOptions,
): StandardSchema<Record<string, unknown>, Record<string, unknown>> {
  const required = () => ownText(english, "issues.required", undefined, locale)
  const missingOf = (missing: readonly string[], values: Record<string, unknown>): StandardIssue[] => {
    const [own, others] = [
      missing.filter((path) => isUnder(path, keys)),
      missing.filter((path) => !isUnder(path, keys)),
    ]
    // Spec: an edit of some of the fields answers for another one only when its own values make it show.
    const saved = isRecord(asked.saved) ? asked.saved : {}
    const before = others.length === 0 ? [] : askedValues(fields, saved, asked).missing
    const after =
      others.length === 0 ? [] : askedValues(fields, { ...values, ...saved, ...pick(values, keys) }, asked).missing
    return [
      ...own.map((path) => ({ code: "required", path: path.split("."), message: required() })),
      ...others
        .filter((path) => after.includes(path) && !before.includes(path))
        .map((path) => ({ path: [], message: `${labelOf?.(path) ?? path}: ${required()}` })),
    ]
  }
  const { types: _types, ...standard } = schema["~standard"]
  return {
    "~standard": {
      ...standard,
      validate(given) {
        const { values, hidden, missing } = askedValues(fields, given, asked)
        const answer = (result: StandardResult<unknown>): Settled => {
          const wrong = (result.issues ?? []).filter((issue) => !isUnder(issuePath(issue), hidden))
          const said = wrong.map(issuePath)
          const lacking = missing.filter((path) => !said.includes(path))
          const issues = [...wrong, ...missingOf(lacking, values)]
          if (issues.length > 0) return { issues }
          const kept = result.issues === undefined && isRecord(result.value) ? result.value : values
          const dropped = hidden.filter((path) => !path.includes("."))
          return replaces ? { value: kept } : { value: without(kept, dropped) }
        }
        const result = schema["~standard"].validate(values)
        return result instanceof Promise ? result.then(answer) : answer(result)
      },
    },
  }
}

const pick = (values: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(values).filter(([key]) => keys.includes(key)))

const without = (values: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key)))

function checkedSchema<T, Id, F>(
  resource: Resource<T, Id, F>,
  stage: FormStage,
  keys: readonly string[],
  schema: StandardSchema<Record<string, unknown>, Record<string, unknown>>,
  { record, session }: Pick<FormSchemaOptions, "record" | "session">,
): StandardSchema<Record<string, unknown>, Record<string, unknown>> {
  const { check }: { check?: AnyFormCheck } = resource.options
  const withRules = (result: Settled, given: unknown): Settled => {
    // Spec: an edit whose record isn't at hand can't be checked against it; the backend does.
    if (result.issues !== undefined || (stage === FormStage.edit && record === undefined)) return result
    const own = resource.formFields(stage)
    const row = stage === FormStage.edit ? record : undefined
    const saved = savedValues(own, row)
    const values = { ...saved, ...(isRecord(given) ? given : {}) }
    const { missing } = askedValues(own, values, { row, session, record: row })
    if (missing.length > 0 || own.some((field) => isWaiting(field, values))) return result
    const found = check?.(values, { row }) ?? {}
    const issues = Object.entries(found).flatMap(([key, text]) => {
      const message = resolveText(text, resource.locale)
      return message === undefined || message === "" ? [] : [ruleIssue(keys.includes(key) ? [key] : [], message)]
    })
    return issues.length > 0 ? { issues } : result
  }
  return {
    "~standard": {
      version: 1,
      vendor: "app-sdk",
      validate(value) {
        const result = schema["~standard"].validate(withoutTransient(resource.formFields(stage), value))
        return result instanceof Promise ? result.then((done) => withRules(done, value)) : withRules(result, value)
      },
    },
  }
}

/**
 * What a form of `keys` checks: the resource's schema for the stage, and its money, whose limits read in the unit people
 * type and whose decimals are its currency's. `undefined` when there's neither.
 */
export function formSchemaOf<T, Id, F>(
  resource: Resource<T, Id, F>,
  stage: FormStage,
  keys: readonly string[],
  { fields = resource.formFields(stage), record, parent, session }: FormSchemaOptions = {},
): StandardSchema<Record<string, unknown>, Record<string, unknown>> | undefined {
  const own = stage === FormStage.create ? resource.options.createSchema : resource.options.updateSchema
  const fieldsOnly = own ?? resource.schema
  const amounts = moneyIn(fields.filter((field) => keys.includes(field.key)))
  const passed = fieldsOnly ? fieldsSchema(fieldsOnly, keys) : anyRecord
  const schema = resource.options.check ? checkedSchema(resource, stage, keys, passed, { record, session }) : passed
  // Spec: another resource's records are saved apart, with a schema of their own.
  const asking = fields.filter((field) => field.relation?.kind !== RelationKind.hasMany)
  const isAsking = asking.some((field) => isRuled(field) || isTrimmed(field))
  if (!fieldsOnly && resource.options.check === undefined && amounts.length === 0 && !isAsking) return undefined
  const whole = amountsSchema(schema, amounts, {
    record,
    parent,
    ...(stage === FormStage.edit ? { saved: record } : {}),
    labelOf: (path) => resource.fieldLabel(path),
    locale: resource.locale,
  })
  const checked = resource.options.check ? readingTransient(whole) : whole
  if (!isAsking) return checked
  const row = stage === FormStage.edit ? record : undefined
  return askedSchema(checked, asking, {
    keys,
    asked: {
      row,
      session,
      record: parent ?? record,
      ...(row === undefined ? {} : { saved: savedValues(resource.formFields(stage), row) }),
    },
    replaces: resource.service.capabilities.replaces === true,
    labelOf: (path) => resource.fieldLabel(path),
    locale: resource.locale,
  })
}

export function issueText(issues: readonly StandardIssue[]) {
  return issues
    .map((issue) => (issuePath(issue) === "" ? issue.message : `${issuePath(issue)}: ${issue.message}`))
    .join("; ")
}
