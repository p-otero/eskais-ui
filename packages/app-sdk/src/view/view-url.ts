import { assumeType } from "../core/assume.ts"
import type { SortSpec } from "../core/contracts.ts"
import { SortDirection } from "../core/constants.ts"
import { isBoolean, isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { isActive } from "../services/memory-query.ts"

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (!isRecord(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .toSorted()
      .map((key) => [key, canonical(value[key])]),
  )
}

export function same(a: unknown, b: unknown) {
  return a === b || JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}

export function compact<F>(filter: Partial<F>): Partial<F> {
  const entries = Object.entries(filter).filter(([, value]) => isActive(value))
  // Workaround: dropping unset keys from a `Partial<F>` leaves a `Partial<F>`, which `Object.fromEntries` can't type.
  return assumeType<Partial<F>>(Object.fromEntries(entries))
}

const sortDirections = valuesOf(SortDirection)

export function encodeSort(sort: readonly SortSpec[]) {
  return sort.map((spec) => `${spec.field}.${spec.direction}`).join(",")
}

export function decodeSort(raw: string | null): SortSpec[] | undefined {
  if (raw === null) return undefined
  return raw
    .split(",")
    .map((part) => {
      const at = part.lastIndexOf(".")
      const direction = part.slice(at + 1)
      return at > 0 && isOneOf(sortDirections, direction) ? { field: part.slice(0, at), direction } : undefined
    })
    .filter((spec): spec is SortSpec => spec !== undefined)
}

export function encodeValue(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((entry) => (isString(entry) ? entry : JSON.stringify(entry)))
  if (isString(value)) return [value]
  if (isNumber(value) || isBoolean(value)) return [String(value)]
  return [JSON.stringify(value)]
}

export function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}
