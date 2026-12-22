import { isRecord, isString } from "../core/guards.ts"

/** Every message of `catalog` into `into`, by its dotted key under `prefix`. */
export function flattenInto(catalog: unknown, prefix: string, into: Map<string, string>): Map<string, string> {
  if (!isRecord(catalog)) return into
  for (const [key, value] of Object.entries(catalog)) {
    const path = prefix === "" ? key : `${prefix}.${key}`
    if (isString(value)) into.set(path, value)
    else flattenInto(value, path, into)
  }
  return into
}
