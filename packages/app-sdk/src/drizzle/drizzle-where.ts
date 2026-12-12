import type { Column, SQL } from "drizzle-orm"

import { SortDirection, ValueType } from "../core/constants.ts"
import type { SortSpec } from "../core/contracts.ts"
import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"
import { isActive } from "../services/memory-query.ts"
import type { DrizzleOperators } from "./drizzle-types.ts"

export type Columns = Readonly<Record<string, Column>>

export const DataType = {
  number: "number",
  boolean: "boolean",
  date: "date",
  bigint: "bigint",
  string: "string",
} as const

const datePattern = /^\d{4}-\d{2}-\d{2}$/u

/** A value from a URL or JSON as the column stores it: `"3"` for an integer, `"true"` for a boolean. */
export function columnValue(column: Column, value: unknown): unknown {
  if (column.dataType === DataType.number && isString(value) && value.trim() !== "" && !Number.isNaN(Number(value)))
    return Number(value)
  if (column.dataType === DataType.boolean && isString(value)) return value === "true"
  if (column.dataType === DataType.date && (isString(value) || isNumber(value))) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? value : date
  }
  if (column.dataType === DataType.bigint && (isString(value) || isNumber(value)))
    return /^-?\d+$/u.test(String(value)) ? BigInt(value) : value
  if (column.dataType === DataType.string && (isNumber(value) || isBoolean(value))) return String(value)
  return value
}

function rangeEnd(column: Column, value: unknown): unknown {
  if (!isString(value) || !datePattern.test(value)) return columnValue(column, value)
  if (column.dataType === DataType.string) return `${value}T23:59:59.999Z`
  return columnValue(column, new Date(`${value}T23:59:59.999Z`).getTime())
}

function compareNumber(orm: DrizzleOperators, column: Column, op: string, value: number): SQL {
  switch (op) {
    case "neq":
      return orm.ne(column, value)
    case "lt":
      return orm.lt(column, value)
    case "lte":
      return orm.lte(column, value)
    case "gt":
      return orm.gt(column, value)
    case "gte":
      return orm.gte(column, value)
    default:
      return orm.eq(column, value)
  }
}

/** The condition `memoryService` applies to one filter value, in SQL. */
export function valueCondition(orm: DrizzleOperators, column: Column, expected: unknown): SQL | undefined {
  if (!isActive(expected)) return undefined
  if (Array.isArray(expected)) {
    const values = expected.filter(isActive).map((entry) => columnValue(column, entry))
    return values.length === 0 ? undefined : orm.inArray(column, values)
  }
  if (isRecord(expected) && ("from" in expected || "to" in expected))
    return orm.and(
      isActive(expected.from) ? orm.gte(column, columnValue(column, expected.from)) : undefined,
      isActive(expected.to) ? orm.lte(column, rangeEnd(column, expected.to)) : undefined,
    )
  if (isRecord(expected) && isString(expected.op)) {
    if (expected.op === "between")
      return isNumber(expected.min) && isNumber(expected.max)
        ? orm.and(orm.gte(column, expected.min), orm.lte(column, expected.max))
        : undefined
    return isNumber(expected.value) ? compareNumber(orm, column, expected.op, expected.value) : undefined
  }
  return orm.eq(column, columnValue(column, expected))
}

// Spec: `!` escapes in every dialect's `LIKE`, where a backslash means something different in each.
const escapeLike = (word: string) => word.replaceAll(/[!%_]/gu, (character) => `!${character}`)

/** Every word in one of `columns`, ignoring case. */
export function searchCondition(
  orm: DrizzleOperators,
  columns: readonly Column[],
  search: string | undefined,
): SQL | undefined {
  if (search === undefined || columns.length === 0) return undefined
  const words = search.toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  return orm.and(
    ...words.map((word) =>
      orm.or(...columns.map((column) => orm.sql`lower(${column}) like ${`%${escapeLike(word)}%`} escape '!'`)),
    ),
  )
}

export function orderOf(orm: DrizzleOperators, columns: Columns, sort: readonly SortSpec[], backward: boolean): SQL[] {
  return sort.map((spec) => {
    const column = columns[spec.field]!
    return (spec.direction === SortDirection.desc) !== backward ? orm.desc(column) : orm.asc(column)
  })
}

/** Rows after (or, `backward`, before) the cursor's row in the sort order: a keyset over every sorted column. */
export function keysetCondition(
  orm: DrizzleOperators,
  columns: Columns,
  sort: readonly SortSpec[],
  values: readonly unknown[],
  backward: boolean,
): SQL | undefined {
  return orm.or(
    ...sort.map((spec, index) => {
      const column = columns[spec.field]!
      const value = values[index]
      const after = (spec.direction === SortDirection.desc) === backward
      const equal = sort.slice(0, index).map((earlier, at) => orm.eq(columns[earlier.field]!, values[at]))
      return orm.and(...equal, after ? orm.gt(column, value) : orm.lt(column, value))
    }),
  )
}

function toBase64Url(text: string) {
  const bytes = new TextEncoder().encode(text)
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "")
}

function fromBase64Url(text: string) {
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"))
  return new TextDecoder().decode(Uint8Array.from(binary, (character) => character.charCodeAt(0)))
}

const portable = (value: unknown): unknown =>
  value instanceof Date ? value.toISOString() : typeof value === ValueType.bigint ? String(value) : value

/** An opaque cursor of a row's sorted values. */
export function encodeCursor(row: Readonly<Record<string, unknown>>, sort: readonly SortSpec[]): string {
  return toBase64Url(JSON.stringify(sort.map((spec) => portable(row[spec.field]))))
}

/** The sorted values a cursor holds, as their columns store them; `undefined` for one this sort didn't write. */
export function decodeCursor(cursor: string, columns: Columns, sort: readonly SortSpec[]): unknown[] | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(fromBase64Url(cursor))
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed) || parsed.length !== sort.length) return undefined
  return parsed.map((value: unknown, index) => columnValue(columns[sort[index]!.field]!, value))
}
