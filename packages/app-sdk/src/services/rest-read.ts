import { assumeType } from "../core/assume.ts"
import { PendingError } from "../core/decision.ts"
import { ServiceErrorKind } from "../core/constants.ts"
import type { Page } from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"
import { rowKeys, rowsOf, totalOf, totalPaths } from "./page-shapes.ts"

/** The answer's `summary`, or else what it says beside the `known` members of a page. */
export function summaryOf(raw: Readonly<Record<string, unknown>>, known: readonly string[]): { summary?: unknown } {
  if (isRecord(raw.summary)) return { summary: raw.summary }
  const rest = Object.fromEntries(Object.entries(raw).filter(([key]) => !known.includes(key)))
  return Object.keys(rest).length === 0 ? {} : { summary: rest }
}

const holdsOnlyTotal = (meta: unknown) => isRecord(meta) && Object.keys(meta).join() === "total"

const pageMembers = [
  ...rowKeys,
  ...totalPaths.flatMap(([key, deeper]) => (deeper === undefined ? [key] : [])),
  "hasMore",
  "nextCursor",
  "prevCursor",
  "summary",
]

/** The rows of a REST body, as the service's `T`. */
export function promisedRows<T>(items: unknown[]): T[] {
  // Workaround: a REST body is JSON the server promises to be rows of `T`; nothing here can check it.
  return assumeType<T[]>(items)
}

export function defaultRead<T>(raw: unknown): Page<T> {
  if (Array.isArray(raw)) return { items: promisedRows<T>(raw) }
  if (!isRecord(raw)) return { items: [] }
  const total = totalOf(raw)
  return {
    items: promisedRows<T>(rowsOf(raw)),
    ...(total === undefined ? {} : { total }),
    ...(isBoolean(raw.hasMore) ? { hasMore: raw.hasMore } : {}),
    ...(isString(raw.nextCursor) || raw.nextCursor === null ? { nextCursor: raw.nextCursor } : {}),
    ...(isString(raw.prevCursor) || raw.prevCursor === null ? { prevCursor: raw.prevCursor } : {}),
    ...summaryOf(raw, holdsOnlyTotal(raw.meta) ? [...pageMembers, "meta"] : pageMembers),
  }
}

export async function json(response: Response): Promise<unknown> {
  const raw = await response.text()
  return raw === "" ? undefined : JSON.parse(raw)
}

export function countOf(raw: unknown): number {
  if (isNumber(raw)) return raw
  if (isString(raw) && raw.trim() !== "" && Number.isFinite(Number(raw))) return Number(raw)
  if (isRecord(raw)) {
    const found = isNumber(raw.count) ? raw.count : totalOf(raw)
    if (found !== undefined) return found
  }
  throw new ServiceFailure(serviceError(ServiceErrorKind.server, "The count endpoint didn't answer with a number."))
}

export function etagKey(id: unknown) {
  return isString(id) || isNumber(id) ? String(id) : undefined
}

/** A write the backend holds for a person to decide later: a 202, with `reason` (or `message`) as its sentence. */
export async function throwIfAwaiting(response: Response): Promise<void> {
  if (response.status !== 202) return
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => undefined)
  const reason = isRecord(body) ? [body.reason, body.message, body.detail].find(isString) : undefined
  throw new PendingError(reason ?? "")
}
