import { CursorDirection, SortDirection } from "./constants.ts"
import { isPagePosition, type Page, type Query, type SortSpec } from "./contracts.ts"
import { isBoolean, isNumber, isRecord, isString } from "./guards.ts"

/** The value at a dotted path: `valueAt(row, "country.name")`. */
export function valueAt(row: unknown, path: string): unknown {
  let current: unknown = row
  for (const segment of path.split(".")) {
    if (!isRecord(current)) return undefined
    current = current[segment]
  }
  return current
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" })

function comparable(value: unknown): string | number | undefined {
  if (isNumber(value)) return value
  if (isBoolean(value)) return value ? 1 : 0
  if (isString(value)) return value
  if (value instanceof Date) return value.getTime()
  return undefined
}

function compare(left: unknown, right: unknown) {
  const a = comparable(left)
  const b = comparable(right)
  if (a === undefined) return b === undefined ? 0 : 1
  if (b === undefined) return -1
  if (isNumber(a) && isNumber(b)) return a - b
  return collator.compare(String(a), String(b))
}

export function sortRows<T>(rows: readonly T[], sort: readonly SortSpec[]): T[] {
  if (sort.length === 0) return [...rows]
  return rows.toSorted((left, right) => {
    for (const spec of sort) {
      const order = compare(valueAt(left, spec.field), valueAt(right, spec.field))
      if (order !== 0) return spec.direction === SortDirection.desc ? -order : order
    }
    return 0
  })
}

/** Whether a filter value filters anything: unset, empty text, an empty list or an empty range doesn't. */
export function isActive(value: unknown): boolean {
  if (value === undefined || value === null) return false
  if (isString(value)) return value.trim() !== ""
  if (Array.isArray(value)) return value.length > 0
  if (isRecord(value) && ("from" in value || "to" in value)) return isActive(value.from) || isActive(value.to)
  return true
}

function timeOf(value: unknown) {
  if (value instanceof Date) return value.getTime()
  if (isString(value) || isNumber(value)) {
    const time = new Date(value).getTime()
    return Number.isNaN(time) ? undefined : time
  }
  return undefined
}

function dayEnd(value: unknown) {
  const time = timeOf(value)
  if (time === undefined) return undefined
  return isString(value) && /^\d{4}-\d{2}-\d{2}$/u.test(value) ? time + 86_399_999 : time
}

const loose = (value: unknown) => (isString(value) || isNumber(value) || isBoolean(value) ? String(value) : value)

/** Whether one row's value matches one filter value: a list, a date range, a number comparison, or equality. */
export function matchesValue(actual: unknown, expected: unknown): boolean {
  if (!isActive(expected)) return true
  if (Array.isArray(expected)) return expected.some((entry) => matchesValue(actual, entry))
  if (Array.isArray(actual)) return actual.some((entry) => matchesValue(entry, expected))
  if (isRecord(expected) && ("from" in expected || "to" in expected)) {
    const time = timeOf(actual)
    if (time === undefined) return false
    const from = timeOf(expected.from)
    const to = dayEnd(expected.to)
    return (from === undefined || time >= from) && (to === undefined || time <= to)
  }
  if (isRecord(expected) && isString(expected.op)) {
    if (!isNumber(actual)) return false
    if (expected.op === "between")
      return isNumber(expected.min) && isNumber(expected.max) ? actual >= expected.min && actual <= expected.max : true
    return isNumber(expected.value) ? compareNumber(expected.op, actual, expected.value) : true
  }
  return loose(actual) === loose(expected)
}

function compareNumber(op: string, actual: number, value: number) {
  switch (op) {
    case "neq":
      return actual !== value
    case "lt":
      return actual < value
    case "lte":
      return actual <= value
    case "gt":
      return actual > value
    case "gte":
      return actual >= value
    default:
      return actual === value
  }
}

export function matchesFilter(row: unknown, filter: unknown): boolean {
  if (!isRecord(filter)) return true
  return Object.entries(filter).every(
    ([key, expected]) => key.startsWith("$") || matchesValue(valueAt(row, key), expected),
  )
}

function textOf(value: unknown, depth = 0): string {
  if (isString(value)) return value
  if (isNumber(value)) return String(value)
  if (depth > 1) return ""
  if (Array.isArray(value)) return value.map((entry) => textOf(entry, depth + 1)).join(" ")
  if (isRecord(value))
    return Object.values(value)
      .map((entry) => textOf(entry, depth + 1))
      .join(" ")
  return ""
}

export function matchesSearch(row: unknown, search: string | undefined): boolean {
  if (search === undefined || search.trim() === "") return true
  const haystack = textOf(row).toLocaleLowerCase()
  return search
    .toLocaleLowerCase()
    .split(/\s+/u)
    .filter(Boolean)
    .every((word) => haystack.includes(word))
}

/** Filters, searches, sorts and pages rows in memory, as a server would. Cursors are offsets. */
export function applyQuery<T>(rows: readonly T[], query: Query<unknown>): Page<T> {
  const matched = sortRows(
    rows.filter((row) => matchesFilter(row, query.filter) && matchesSearch(row, query.search)),
    query.sort,
  )
  const size = Math.max(1, Math.trunc(query.size))
  if (isPagePosition(query.position)) {
    const page = Math.max(1, Math.trunc(query.position.page))
    const start = (page - 1) * size
    const items = matched.slice(start, start + size)
    return { items, total: matched.length, hasMore: start + size < matched.length, hasPrevious: page > 1 }
  }
  const offset = query.position.cursor === null ? 0 : Number(query.position.cursor) || 0
  const start = query.position.direction === CursorDirection.backward ? Math.max(0, offset - size) : offset
  const items = matched.slice(start, start + size)
  return {
    items,
    total: matched.length,
    hasMore: start + size < matched.length,
    hasPrevious: start > 0,
    nextCursor: start + size < matched.length ? String(start + size) : null,
    prevCursor: start > 0 ? String(start) : null,
  }
}
