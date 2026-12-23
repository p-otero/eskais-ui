import { warnInDevelopment } from "../core/development.ts"
import { isRecord } from "../core/guards.ts"
import { saidOf } from "../field/field-said.ts"
import type { Fields } from "../field/field.ts"
import { isValidationFailure, validate, type StandardSchema } from "./standard-schema.ts"

export type CheckedResource = {
  readonly key: string
  readonly options: { readonly schema?: StandardSchema }
  readonly fields: Fields
}

type Path = readonly PropertyKey[]

const reported = new Set<string>()

const at = (row: unknown, path: Path): unknown =>
  path.reduce<unknown>(
    (value, key) => (isRecord(value) || Array.isArray(value) ? Reflect.get(value, key) : undefined),
    row,
  )

// Spec: a value may be a person's data, so the console gets what kind it is and never the value.
function kindOf(value: unknown): string {
  if (value === undefined) return "nothing"
  if (value === null) return "`null`"
  return Array.isArray(value) ? "a list" : typeof value === "object" ? "an object" : `a ${typeof value}`
}

function fixFor(value: unknown): string {
  if (value === null) return "`nullable: true` if it may be empty"
  if (value === undefined) return "`loaded: Loaded.detail` if only the record's own read brings it"
  return "another field function, value or limit if the backend is right"
}

/** Spec: a list's entries are one field, so `lines.0.price` and `lines.1.price` are both `lines.price`. */
const fieldOf = (path: Path) => path.filter((key) => !/^\d+$/u.test(String(key))).join(".")

/** `checkRows`, loaded in development only. */
export async function warnMisfits({ key, options, fields }: CheckedResource, rows: readonly unknown[]): Promise<void> {
  const { schema } = options
  if (schema === undefined) return
  for (const row of rows) {
    // oxlint-disable-next-line no-await-in-loop -- Spec: rows in their order, so the first that doesn't fit is the one told
    const result = await validate(schema, row)
    if (!isValidationFailure(result)) continue
    for (const issue of result.issues) {
      const path = (issue.path ?? []).map((part) => (typeof part === "object" ? part.key : part))
      const name = [key, fieldOf(path)].filter((part) => part !== "").join(".")
      const value = at(row, path)
      const field = fields[String(path[0])]
      // Spec: a backend leaves out what the person may not see, which the field's `can` already says.
      const isWithheld = value === undefined && field !== undefined && saidOf(field).can !== undefined
      if (isWithheld || reported.has(name)) continue
      reported.add(name)
      warnInDevelopment(
        `${name}: the backend sent ${kindOf(value)}, which doesn't fit what \`fields\` declares (${issue.message}). Say ${fixFor(value)}, or fix the backend.`,
      )
    }
  }
}
