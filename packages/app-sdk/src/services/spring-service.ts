import { assumeType } from "../core/assume.ts"
import { PagePositionKind, TotalKind } from "../core/constants.ts"
import type { Page, ResourceService } from "../core/contracts.ts"
import type { ServiceError } from "../core/errors.ts"
import { isBoolean, isNumber, isRecord, isString } from "../core/guards.ts"
import { summaryOf } from "./rest-read.ts"
import { restService, type RestServiceOptions } from "./rest-service.ts"

/** Spring Data's `Page<T>`, or the `PagedModel` that `VIA_DTO` serialization writes (`page: {…}`). */
export type SpringPage<T> = {
  content: T[]
  totalElements?: number
  totalPages?: number
  number?: number
  size?: number
  first?: boolean
  last?: boolean
  hasNext?: boolean
  page?: { size?: number; number?: number; totalElements?: number; totalPages?: number }
}

export type SpringServiceOptions<T, F, Id = unknown, Create = Partial<T>> = Omit<
  RestServiceOptions<T, F, Id, Create>,
  "pageBase" | "position" | "read" | "sortStyle" | "total" | "includeParams"
> & {
  /** A `Slice<T>` backend: no total, only whether another slice follows. */
  slice?: boolean
  select?: (raw: unknown) => unknown
  /**
   * One spring-filter expression in `?filter=` instead of a parameter per field; `true` writes it with `springFilter`.
   */
  springFilter?: boolean | ((filter: F) => string | undefined)
  /** By default a constraint violation's method and argument are dropped: `create.arg0.email` is `email`. */
  fieldPath?: (path: string) => string
  /** `?projection=customer,tags` by default; `false` sends nothing. */
  projection?: false | ((include: readonly string[]) => Record<string, string>)
}

const quote = (value: string) => `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`

function literal(value: unknown): string | undefined {
  if (isString(value)) return quote(value)
  if (isNumber(value) || isBoolean(value)) return String(value)
  if (value instanceof Date) return quote(value.toISOString())
  return undefined
}

function clauses(path: string, value: unknown): string[] {
  if (value === undefined || value === null || value === "") return []
  if (Array.isArray(value)) {
    const entries: readonly unknown[] = value
    const items = entries.flatMap((entry) => {
      const text = literal(entry)
      return text === undefined ? [] : [text]
    })
    return items.length === 0 ? [] : [`${path} in [${items.join(", ")}]`]
  }
  if (isRecord(value)) {
    const lower = value.from ?? value.min ?? value.gte
    const upper = value.to ?? value.max ?? value.lte
    if (lower !== undefined || upper !== undefined) {
      const low = literal(lower)
      const high = literal(upper)
      return [
        ...(low === undefined ? [] : [`${path} >: ${low}`]),
        ...(high === undefined ? [] : [`${path} <: ${high}`]),
      ]
    }
    return Object.entries(value).flatMap(([key, entry]) => clauses(`${path}.${key}`, entry))
  }
  const text = literal(value)
  return text === undefined ? [] : [`${path} : ${text}`]
}

/**
 * A value is `field : 'x'`, a list `field in ['a', 'b']`, a range (`{ from, to }`, `{ min, max }`) `field >: a and
 * field <: b`, a nested record `country.code : 'ES'`.
 */
export function springFilter(filter: unknown): string | undefined {
  if (!isRecord(filter)) return undefined
  const parts = Object.entries(filter).flatMap(([key, value]) => clauses(key, value))
  return parts.length === 0 ? undefined : parts.join(" and ")
}

/**
 * A list repeats its parameter (`status=a&status=b`), a nested record goes by dotted path (`createdAt.from=…`), a date
 * as ISO text.
 */
export function springParams(filter: unknown, prefix = ""): Record<string, unknown> {
  if (!isRecord(filter)) return {}
  const params: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(filter)) {
    const name = `${prefix}${key}`
    if (value instanceof Date) params[name] = value.toISOString()
    else if (isRecord(value)) Object.assign(params, springParams(value, `${name}.`))
    else params[name] = value
  }
  return params
}

const violationPrefix = /^[A-Za-z_$][\w$]*\.arg\d+\./u

const springMembers = [
  "content",
  "page",
  "pageable",
  "number",
  "size",
  "numberOfElements",
  "totalElements",
  "totalPages",
  "hasNext",
  "first",
  "last",
  "empty",
  "sort",
  "summary",
]

function readSpringPage<T>(raw: unknown, slice: boolean): Page<T> {
  if (Array.isArray(raw)) {
    // Workaround: a body that is a bare list is the server's rows, typed by the service's `T`.
    return { items: assumeType<T[]>(raw) }
  }
  if (!isRecord(raw) || !Array.isArray(raw.content)) return { items: [] }
  const meta = isRecord(raw.page) ? raw.page : raw
  const number = isNumber(meta.number) ? meta.number : undefined
  const totalPages = isNumber(meta.totalPages) ? meta.totalPages : undefined
  const totalElements = isNumber(meta.totalElements) ? meta.totalElements : undefined
  const hasMore = isBoolean(raw.hasNext)
    ? raw.hasNext
    : isBoolean(raw.last)
      ? !raw.last
      : number !== undefined && totalPages !== undefined
        ? number + 1 < totalPages
        : undefined
  const hasPrevious = isBoolean(raw.first) ? !raw.first : number === undefined ? undefined : number > 0
  return {
    // Workaround: `content` is checked to be a list above; its rows are the server's, typed by the service's `T`.
    items: assumeType<T[]>(raw.content),
    ...(slice || totalElements === undefined ? {} : { total: totalElements }),
    ...(hasMore === undefined ? {} : { hasMore }),
    ...(hasPrevious === undefined ? {} : { hasPrevious }),
    ...summaryOf(raw, springMembers),
  }
}

/**
 * Spring Data's `Pageable` (`?page=0&size=25&sort=name,asc`), a `Page<T>`, `PagedModel` or (with `slice`) `Slice<T>`
 * answer, and `ProblemDetail` and Bean Validation errors as `ServiceError`s with their field errors.
 */
export function springService<T, Id = string, F = Record<string, unknown>, Create = Partial<T>, Update = Partial<T>>(
  base: string,
  options: SpringServiceOptions<T, F, Id, Create> = {},
): ResourceService<T, Id, F, Create, Update> {
  const { slice = false, select, springFilter: expression, fieldPath, projection, ...rest } = options
  const pathOf = fieldPath ?? ((path: string) => path.replace(violationPrefix, ""))
  const mapError = (error: ServiceError): ServiceError => {
    const mapped = error.fields
      ? { ...error, fields: error.fields.map((field) => ({ ...field, path: pathOf(field.path) })) }
      : error
    return rest.mapError ? rest.mapError(mapped) : mapped
  }
  const writeExpression =
    expression === true ? (filter: F) => springFilter(filter) : expression === false ? undefined : expression
  const service = restService<T, Id, F, Create, Update>(base, {
    ...rest,
    pageBase: 0,
    position: PagePositionKind.page,
    total: slice ? TotalKind.none : TotalKind.exact,
    filterParams:
      rest.filterParams ??
      (writeExpression
        ? (filter) => {
            const text = writeExpression(filter)
            return text === undefined ? {} : { filter: text }
          }
        : springParams),
    read: (raw) => readSpringPage<T>(select ? select(raw) : raw, slice),
    includeParams:
      projection === false
        ? false
        : (projection ?? ((include: readonly string[]) => ({ projection: include.join(",") }))),
    mapError,
  })
  return service.wire ? { ...service, wire: { ...service.wire, spring: { slice } } } : service
}
