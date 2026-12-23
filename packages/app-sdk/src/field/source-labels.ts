import { fromKeys } from "../core/from-keys.ts"
import { isRecord, isString } from "../core/guards.ts"
import type { LabelledKey } from "./field-types.ts"
import type { Fields } from "./field.ts"

/** The labels fields give as a plain text, by field: what a translation has to word. */
export function sourceLabels<Fs>(fields: Fields): { readonly [K in LabelledKey<Fs>]: string } {
  const labelAt = (key: string) => {
    const options = fields[key]?.options
    return isRecord(options) && isString(options.label) ? options.label : undefined
  }
  const isLabelled = (key: string): key is LabelledKey<Fs> & string => labelAt(key) !== undefined
  return fromKeys<{ readonly [K in LabelledKey<Fs>]: string }>(
    Object.keys(fields).filter(isLabelled),
    (key) => labelAt(String(key)) ?? String(key),
  )
}
