import { assumeType } from "../core/assume.ts"
import { ServiceErrorKind } from "../core/constants.ts"
import type { Page } from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"
import { valueAt } from "./memory-query.ts"

// Workaround: a REST body is JSON the server promises to be rows of `T`; nothing here can check it.
const promisedRows = <T>(items: unknown[]) => assumeType<T[]>(items)

export function defaultRead<T>(raw: unknown): Page<T> {
  if (Array.isArray(raw)) return { items: promisedRows<T>(raw) }
  if (!isRecord(raw)) return { items: [] }
  const items = Array.isArray(raw.items)
    ? raw.items
    : Array.isArray(raw.data)
      ? raw.data
      : Array.isArray(raw.content)
        ? raw.content
        : []
  return {
    items: promisedRows<T>(items),
    ...(isNumber(raw.total) ? { total: raw.total } : isNumber(raw.totalElements) ? { total: raw.totalElements } : {}),
    ...(isBoolean(raw.hasMore) ? { hasMore: raw.hasMore } : {}),
    ...(isString(raw.nextCursor) || raw.nextCursor === null ? { nextCursor: raw.nextCursor } : {}),
    ...(isString(raw.prevCursor) || raw.prevCursor === null ? { prevCursor: raw.prevCursor } : {}),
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
    const found = [raw.count, raw.total, raw.totalElements].find(isNumber)
    if (found !== undefined) return found
  }
  throw new ServiceFailure(serviceError(ServiceErrorKind.server, "The count endpoint didn't answer with a number."))
}

export function etagKey(row: unknown) {
  const id = valueAt(row, "id")
  return isString(id) || isNumber(id) ? String(id) : undefined
}

/** Throws the refusal of a write the backend holds for a person's approval: a 202 with the refusal's JSON. */
export async function throwIfAwaiting(response: Response): Promise<void> {
  if (response.status !== 202) return
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => undefined)
  // Perf: only an app whose backend asks for approvals loads their code.
  const { approvalRefusalOf } = await import("../approval/approval-refusal.ts")
  const refusal = approvalRefusalOf(body)
  if (refusal) throw refusal
}
