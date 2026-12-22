import { relationIn } from "./field-relations.ts"
import { inputKeyOf, saidOf } from "./field-said.ts"
import type { Fields } from "./field.ts"

function reaches(fields: Fields, path: string): boolean {
  const [head = "", ...rest] = path.split(".")
  const own = Object.entries(fields).find(
    ([key, field]) => key === head || inputKeyOf(key, field) === head || relationIn(key, field, fields)?.name === head,
  )
  if (own === undefined) return false
  if (rest.length === 0) return true
  const said = saidOf(own[1])
  const children = said.fields ?? said.resource?.().fields
  // Spec: a record described by a schema of the app's, which can't be asked for its keys.
  return children === undefined || Object.keys(children).length === 0 || reaches(children, rest.join("."))
}

/**
 * Fails for a `currencyField` of `children` that no field beside it or of the record it's in has. Spec: the compiler
 * says it of a resource's own fields; a `hasMany` names its resource by a function or a key, which it can't read.
 */
export function assertCurrencyPaths(under: string, children: Fields, ...records: readonly Fields[]): void {
  for (const [key, field] of Object.entries(children)) {
    const { currencyField } = saidOf(field)
    if (currencyField === undefined || reaches(children, currencyField)) continue
    // Spec: a resource with no fields says nothing of its records.
    if (records.some((fields) => Object.keys(fields).length === 0 || reaches(fields, currencyField))) continue
    throw new TypeError(
      `"${under}.${key}" has \`currencyField: "${currencyField}"\`, which is no field of its row nor of the record it's in.`,
    )
  }
}
