import { isNumber, isRecord } from "../core/guards.ts"

type Body = Readonly<Record<string, unknown>>

/** The keys a page's rows go under, in the order they're looked for: what the default `read` reads and the OpenAPI document says. */
export const rowKeys: readonly string[] = ["items", "data", "content"]

/** The other names a feed's rows go under. */
export const auditLists: readonly string[] = ["entries"]
export const revisionLists: readonly string[] = ["revisions"]
export const messageLists: readonly string[] = ["messages"]

/** The paths a page's total goes under, in the order they're looked for. */
export const totalPaths: readonly (readonly [string, ...string[]])[] = [["total"], ["totalElements"], ["meta", "total"]]

/** The shapes in words, for the document and for a contract that finds none of them. */
export const pageShapesText = (keys: readonly string[]): string =>
  `a bare array, or an object with its rows in ${keys.map((key) => `\`${key}\``).join(" or ")} and how many there are in ${totalPaths.map((path) => `\`${path.join(".")}\``).join(" or ")}`

/** The rows of a page, under the first of `keys` that has a list. */
export const rowsOf = (raw: Body, keys: readonly string[] = rowKeys): unknown[] =>
  keys.map((key) => raw[key]).find(Array.isArray) ?? []

/** What a page says there is in all. */
export const totalOf = (raw: Body): number | undefined =>
  totalPaths.map((path) => path.reduce<unknown>((at, key) => (isRecord(at) ? at[key] : undefined), raw)).find(isNumber)
