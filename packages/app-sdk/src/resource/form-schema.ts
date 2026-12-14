import { FormStage } from "../core/constants.ts"
import { isRecord } from "../core/guards.ts"
import type { Resource } from "./resource.ts"
import { amountsSchema, inMinorUnits, type AmountField, type AmountsSchemaOptions } from "./amounts.ts"
import { issuePath, type StandardIssue, type StandardResult, type StandardSchema } from "./schema.ts"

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
  fields?: readonly AmountField[] | undefined
} & Omit<AmountsSchemaOptions, "locale">

const anyRecord: StandardSchema<Record<string, unknown>, Record<string, unknown>> = {
  "~standard": { version: 1, vendor: "app-sdk", validate: (value) => ({ value: isRecord(value) ? value : {} }) },
}

/**
 * What a form of `keys` checks: the resource's schema for the stage, and its amounts in minor units, whose limits read
 * in the unit people type. `undefined` when there's neither.
 */
export function formSchemaOf<T, Id, F>(
  resource: Resource<T, Id, F>,
  stage: FormStage,
  keys: readonly string[],
  { fields = resource.fields(stage), record, parent }: FormSchemaOptions = {},
): StandardSchema<Record<string, unknown>, Record<string, unknown>> | undefined {
  const own = stage === FormStage.create ? resource.options.createSchema : resource.options.updateSchema
  const schema = own ?? resource.schema
  const amounts = inMinorUnits(fields.filter((field) => keys.includes(field.key)))
  if (!schema && amounts.length === 0) return undefined
  return amountsSchema(schema ? fieldsSchema(schema, keys) : anyRecord, amounts, {
    record,
    parent,
    locale: resource.locale,
  })
}

export function issueText(issues: readonly StandardIssue[]) {
  return issues
    .map((issue) => (issuePath(issue) === "" ? issue.message : `${issuePath(issue)}: ${issue.message}`))
    .join("; ")
}
