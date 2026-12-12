import { isNumber, isRecord, isString } from "../core/guards.ts"
import type { Columns } from "./drizzle-where.ts"

const uniqueCodes = new Set(["SQLITE_CONSTRAINT_UNIQUE", "SQLITE_CONSTRAINT_PRIMARYKEY", "23505", "ER_DUP_ENTRY"])
const sqliteColumn = /UNIQUE constraint failed: [\w"`]+\.([\w"`]+)/u
const postgresColumn = /Key \(([^)]+)\)=/u

function keyOf(name: string, columns: Columns): string | undefined {
  const bare = name.replaceAll(/["`]/gu, "")
  return Object.entries(columns).find(([, column]) => column.name === bare)?.[0]
}

function codeOf(error: Record<string, unknown>) {
  const code = error.code
  if (isString(code)) return code
  return isNumber(error.errno) && error.errno === 1062 ? "ER_DUP_ENTRY" : undefined
}

/**
 * Whether `error` (or what it wraps: drizzle's `DrizzleQueryError`, a driver's own) is a unique-constraint violation:
 * `false` when it isn't, else the key of the column it names, or `undefined` when the driver doesn't say.
 */
export function isUniqueViolation(error: unknown, columns: Columns): string | undefined | false {
  let current: unknown = error
  for (let depth = 0; depth < 5 && isRecord(current); depth += 1) {
    const code = codeOf(current)
    const message = isString(current.message) ? current.message : ""
    if ((code !== undefined && uniqueCodes.has(code)) || sqliteColumn.test(message)) {
      const detail = isString(current.detail) ? current.detail : ""
      const named = sqliteColumn.exec(message)?.[1] ?? postgresColumn.exec(detail)?.[1]
      return named === undefined ? undefined : keyOf(named, columns)
    }
    current = current.cause
  }
  return false
}
