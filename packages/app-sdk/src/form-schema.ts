import { FormStage } from "./constants.ts"
import { isRecord } from "./guards.ts"
import type { Resource } from "./resource.ts"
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
 * A Standard Schema that validates only `keys` of a record against the full schema: a create form that has no `id`,
 * no timestamps and no read-only fields still checks every field it shows, with the schema's own messages. A
 * schema that answers synchronously still does.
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

/** The schema a resource's form validates with: `createSchema`/`updateSchema`, else its schema over the shown fields. */
export function formSchemaOf<T, Id, F>(resource: Resource<T, Id, F>, stage: FormStage, keys: readonly string[]) {
  const own = stage === FormStage.create ? resource.options.createSchema : resource.options.updateSchema
  if (own) return fieldsSchema(own, keys)
  const schema = resource.schema
  if (!schema) return undefined
  return fieldsSchema(schema, keys)
}

/** The message of each issue, with its path: `email: Invalid email`. */
export function issueText(issues: readonly StandardIssue[]) {
  return issues
    .map((issue) => (issuePath(issue) === "" ? issue.message : `${issuePath(issue)}: ${issue.message}`))
    .join("; ")
}
