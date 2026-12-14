import {
  ErrorReason,
  JsonFormat,
  JsonType,
  PagePositionKind,
  ServiceErrorKind,
  TargetKind,
  TotalKind,
} from "../core/constants.ts"
import type { CallContext, Page, Query, ResourceService, Target, Version } from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isNumber, isRecord } from "../core/guards.ts"
import { applyQuery, matchesFilter, matchesSearch, valueAt } from "./memory-query.ts"
import { assumeType } from "../core/assume.ts"
import { createRng, type Rng } from "./rng.ts"
import {
  isStandardSchema,
  isValidationFailure,
  issuePath,
  validate,
  zodIntrospect,
  type Introspect,
  type SchemaProperty,
  type StandardSchema,
} from "../resource/schema.ts"

type IdOf<T> = T extends { id: infer Id } ? Id : string

export type MemoryServiceOptions<T> = {
  /** Default 1. */
  seed?: number
  /** Default 50. */
  count?: number
  rows?: readonly T[]
  generate?: Partial<Record<string, (rng: Rng, index: number) => unknown>>
  /** In ms, or a range to pick from. */
  latency?: number | readonly [min: number, max: number]
  /** From 0 to 1: the share of calls that fail with a retryable server error. */
  failRate?: number
  /**
   * `versionOf` reads a version from the copy it's given, made from the record's content as it was read, so a write
   * from a copy read before someone else's save is an `ErrorReason.editConflict`.
   */
  versioned?: boolean
  softDelete?: boolean
  /** Runs on every read; what it adds is never stored. */
  expand?: (row: T) => T
  introspect?: Introspect
  /** A fixed date by default. */
  now?: Date
  /** The field with each record's id, `"id"` by default: `"code"` for records keyed by a code. */
  idField?: string
  /**
   * What a page says over every row that matches its filter and search, for a resource with a `summary`:
   * `(rows) => ({ amount: sumOf(rows) })`.
   */
  summary?: (rows: readonly T[], query: Query<Record<string, unknown>>) => unknown
  /** The endpoints the actions' `request`s call, by their path: `{ "{id}/approve": () => ({ status: "approved" }) }`. */
  requests?: Readonly<Record<string, MemoryRequest<T>>>
}

/**
 * What an endpoint of the backend would do, for an action's `request`: with a row, the changes it saves (the answer is
 * the record with them); without one, or for a request with `returns`, the answer itself. Throw a `ServiceFailure` to
 * refuse it.
 */
export type MemoryRequest<T> = (body: Readonly<Record<string, unknown>>, row: T | undefined) => unknown

export type MemoryService<T, Id> = ResourceService<T, Id> & {
  rows(): T[]
  reset(): void
}

const firstNames = [
  "Ana",
  "Luis",
  "Marta",
  "Jorge",
  "Lucía",
  "Pablo",
  "Elena",
  "Diego",
  "Sara",
  "Hugo",
  "Irene",
  "Raúl",
]
const lastNames = ["García", "Martín", "López", "Sánchez", "Pérez", "Gómez", "Ruiz", "Díaz", "Moreno", "Álvarez"]
const companyWords = ["Acme", "Nova", "Atlas", "Cobalto", "Delta", "Faro", "Lince", "Olivo", "Prisma", "Vela", "Zenit"]
const companySuffixes = ["S.L.", "S.A.", "Group", "Labs", "& Co."]
const words = ["alpha", "bravo", "cedar", "dune", "ember", "fjord", "grove", "harbor", "iris", "jade", "kelp", "lumen"]

const fixedNow = new Date("2026-06-01T09:00:00.000Z")

function ascii(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/gu, "")
    .replace(/[^a-z0-9]/giu, "")
    .toLowerCase()
}

function generateString(property: SchemaProperty, rng: Rng, index: number, now: Date): string {
  const key = property.key.toLowerCase()
  if (property.enum) return rng.pick(property.enum)
  if (property.format === JsonFormat.email)
    return `${ascii(rng.pick(firstNames))}.${ascii(rng.pick(lastNames))}${String(index + 1)}@example.com`
  if (property.format === JsonFormat.dateTime) {
    const back = rng.int(0, 730 * 24 * 60) * 60_000
    return new Date(now.getTime() - back).toISOString()
  }
  if (property.format === JsonFormat.date)
    return new Date(now.getTime() - rng.int(0, 730) * 86_400_000).toISOString().slice(0, 10)
  if (property.format === JsonFormat.time)
    return `${String(rng.int(8, 19)).padStart(2, "0")}:${String(rng.int(0, 3) * 15).padStart(2, "0")}`
  if (property.format === JsonFormat.uuid) return `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`
  if (property.format === JsonFormat.uri || property.format === JsonFormat.url)
    return `https://example.com/${String(index + 1)}`
  if (property.minLength !== undefined && property.minLength === property.maxLength)
    return Array.from({ length: property.minLength }, () => String.fromCodePoint(65 + rng.int(0, 25))).join("")
  if (/(?:number|^code|ref)$/u.test(key)) return `${key.slice(0, 2).toUpperCase()}-${String(10_000 + index + 1)}`
  let text: string
  if (key === "name" || key.endsWith("name"))
    text = rng.bool(0.5)
      ? `${rng.pick(firstNames)} ${rng.pick(lastNames)}`
      : `${rng.pick(companyWords)} ${rng.pick(companyWords)} ${rng.pick(companySuffixes)}`
  else if (/^(?:title|label)$/u.test(key)) text = `${rng.pick(companyWords)} ${rng.pick(words)}`
  else text = Array.from({ length: rng.int(2, 6) }, () => rng.pick(words)).join(" ")
  const max = property.maxLength ?? 200
  const fitted = text.slice(0, max)
  return fitted.length >= (property.minLength ?? 0) ? fitted : fitted.padEnd(property.minLength ?? 0, "x")
}

function generateNumber(property: SchemaProperty, rng: Rng): number {
  const key = property.key.toLowerCase()
  const min = property.minimum ?? 0
  const money = ["total", "price", "amount", "balance", "cost"].some((word) => key.includes(word))
  const max = property.maximum ?? (money ? 5000 : 1000)
  if (property.type === JsonType.integer || !money) return rng.int(Math.ceil(min), Math.floor(max))
  return Math.round((min + rng.next() * (max - min)) * 100) / 100
}

function generateValue(property: SchemaProperty, rng: Rng, index: number, now: Date): unknown {
  const { type, items, properties } = property
  if (type === JsonType.string) return generateString(property, rng, index, now)
  if (type === JsonType.number || type === JsonType.integer) return generateNumber(property, rng)
  if (type === JsonType.boolean) return rng.bool()
  if (type === JsonType.array)
    return items ? Array.from({ length: rng.int(0, 3) }, (_, at) => generateValue(items, rng, index + at, now)) : []
  if (type === JsonType.object) return properties ? generateObject(properties, rng, index, now, {}) : {}
  return property.enum ? rng.pick(property.enum) : undefined
}

function generateObject(
  properties: readonly SchemaProperty[],
  rng: Rng,
  index: number,
  now: Date,
  generators: MemoryServiceOptions<unknown>["generate"],
): Record<string, unknown> {
  const row: Record<string, unknown> = {}
  for (const property of properties) {
    const own = generators?.[property.key]
    if (own) row[property.key] = own(rng, index)
    else if (property.key === "id") row.id = property.type === JsonType.string ? String(index + 1) : index + 1
    else if (property.required) row[property.key] = generateValue(property, rng, index, now)
  }
  return row
}

function wait(ms: number, signal: AbortSignal) {
  if (ms <= 0) return signal.aborted ? Promise.reject(abortReason(signal)) : Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortReason(signal))
    }
    signal.addEventListener("abort", onAbort, { once: true })
  })
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted.", "AbortError")
}

function idKey(id: unknown) {
  return String(id)
}

function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`
  if (isRecord(value))
    return `{${Object.keys(value)
      .toSorted()
      .map((key) => `${JSON.stringify(key)}:${sortedJson(value[key])}`)
      .join(",")}}`
  return JSON.stringify(value) ?? "null"
}

function contentVersion(values: readonly unknown[]): string {
  const text = sortedJson(values)
  let hash = 0x81_1c_9d_c5
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01_00_01_93)
  return (hash >>> 0).toString(36)
}

function schemaOf<T>(resource: { schema: StandardSchema<unknown, T> } | StandardSchema<unknown, T>) {
  return isStandardSchema(resource) ? resource : resource.schema
}

const deletedKey = "deleted"

export function memoryService<T, Id = IdOf<T>>(
  resource: StandardSchema<unknown, T> | { schema: StandardSchema<unknown, T> },
  options: MemoryServiceOptions<T> = {},
): MemoryService<T, Id> {
  const schema = schemaOf(resource)
  const now = options.now ?? fixedNow
  const properties = (options.introspect ?? zodIntrospect)(schema) ?? []
  const make = (): T[] => {
    if (options.rows) return options.rows.map((row) => structuredClone(row))
    const rng = createRng(options.seed ?? 1)
    const generators = options.generate
    const rows: T[] = []
    for (let index = 0; index < (options.count ?? 50); index++) {
      // Workaround: a row generated from the schema's own JSON Schema is a T by construction; validating it would be async.
      rows.push(assumeType<T>(generateObject(properties, rng, index, now, generators)))
    }
    return rows
  }
  let rows = make()
  let deleted = new Set<string>()
  // Spec: an id is taken before the row is validated, so creates that overlap never share one.
  let issued = 0
  const jitter = createRng((options.seed ?? 1) + 1)
  const idField = options.idField ?? "id"
  // Workaround: `Id` is the type of the rows' `id`, which TypeScript can't read back from a generic `T`.
  const idOf = (row: T): Id => assumeType<Id>(valueAt(row, idField))
  const expand = (row: T) => (options.expand ? options.expand(structuredClone(row)) : structuredClone(row))

  async function call(context: CallContext) {
    const latency = options.latency ?? 0
    const ms = isNumber(latency) ? latency : jitter.int(latency[0], latency[1])
    await wait(ms, context.signal)
    if (options.failRate !== undefined && Math.random() < options.failRate)
      throw new ServiceFailure(
        serviceError(ServiceErrorKind.server, "The in-memory service failed on purpose.", { status: 503 }),
      )
  }

  const live = () => rows.filter((row) => !deleted.has(idKey(idOf(row))))
  const find = (id: Id) => rows.find((row) => idKey(idOf(row)) === idKey(id))
  const notFound = (id: Id) =>
    new ServiceFailure(serviceError(ServiceErrorKind.notFound, `There is no record ${idKey(id)}.`, { status: 404 }))

  const versionKeys = (row: T) => {
    if (properties.length > 0) return properties.map((property) => property.key)
    const stored = find(idOf(row)) ?? row
    return isRecord(stored) ? Object.keys(stored) : []
  }
  const versionOf = (row: T): Version | undefined =>
    options.versioned === true
      ? contentVersion(versionKeys(row).map((key) => (isRecord(row) ? row[key] : undefined)))
      : undefined
  const stale = (current: T, version: Version | undefined) =>
    options.versioned === true && version !== undefined && version !== versionOf(expand(current))
  const changed = (current: T) =>
    new ServiceFailure(
      serviceError(ServiceErrorKind.conflict, "The record changed since it was read.", {
        status: 409,
        reason: ErrorReason.editConflict,
        current: expand(current),
      }),
    )

  async function checked(value: unknown): Promise<T> {
    const result = await validate(schema, value)
    if (!isValidationFailure(result)) return result.value
    const fields = result.issues.map((issue) => ({ path: issuePath(issue), message: issue.message }))
    throw new ServiceFailure(
      serviceError(ServiceErrorKind.validation, fields[0]?.message ?? "The record isn't valid.", {
        status: 422,
        fields,
      }),
    )
  }

  function stamp(row: Record<string, unknown>, created: boolean) {
    const at = new Date().toISOString()
    for (const property of properties) {
      if (property.format !== JsonFormat.dateTime) continue
      if (property.key === "updatedAt" || (created && property.key === "createdAt")) row[property.key] = at
    }
  }

  function targetRows(target: Target<Id, unknown>) {
    if (target.kind === TargetKind.ids) {
      const wanted = new Set(target.ids.map(idKey))
      return rows.filter((row) => wanted.has(idKey(idOf(row))))
    }
    const except = new Set(target.except.map(idKey))
    return live().filter(
      (row) => matchesFilter(row, target.filter) && matchesSearch(row, target.search) && !except.has(idKey(idOf(row))),
    )
  }

  async function change(id: Id, patch: unknown, context: Parameters<ResourceService<T, Id>["update"]>[2]): Promise<T> {
    await call(context)
    const current = find(id)
    if (current === undefined || deleted.has(idKey(id))) throw notFound(id)
    if (stale(current, context.version)) throw changed(current)
    const draft: Record<string, unknown> = {
      ...(isRecord(current) ? current : {}),
      ...(isRecord(patch) ? patch : {}),
    }
    draft[idField] = idOf(current)
    stamp(draft, false)
    const row = await checked(draft)
    rows = rows.map((entry) => (idKey(idOf(entry)) === idKey(id) ? row : entry))
    return expand(row)
  }

  const service: MemoryService<T, Id> = {
    capabilities: {
      position: PagePositionKind.page,
      total: TotalKind.exact,
      bulkByQuery: true,
      ...(options.versioned === true ? { versioned: true } : {}),
      ...(options.softDelete === true ? { restore: true } : {}),
    },
    rows: () => live().map((row) => structuredClone(row)),
    reset() {
      rows = make()
      deleted = new Set()
      issued = 0
    },
    async list(query: Query<Record<string, unknown>>, context) {
      await call(context)
      const showDeleted = isRecord(query.filter) && query.filter[deletedKey] === true
      const pool = showDeleted ? rows.filter((row) => deleted.has(idKey(idOf(row)))) : live()
      const { [deletedKey]: _deleted, ...filter } = query.filter
      const shown = pool.map(expand)
      const page: Page<T> = applyQuery(shown, { ...query, filter })
      if (!options.summary) return page
      const matching = shown.filter((row) => matchesFilter(row, filter) && matchesSearch(row, query.search))
      return { ...page, summary: options.summary(matching, { ...query, filter }) }
    },
    async count(filter, context) {
      await call(context)
      return live()
        .map(expand)
        .filter((row) => matchesFilter(row, filter) && matchesSearch(row, context.search)).length
    },
    async get(id, context) {
      await call(context)
      const row = find(id)
      if (row === undefined || deleted.has(idKey(id))) throw notFound(id)
      return expand(row)
    },
    async getMany(ids, context) {
      await call(context)
      const wanted = new Set(ids.map(idKey))
      return live()
        .filter((row) => wanted.has(idKey(idOf(row))))
        .map(expand)
    },
    async create(input, context) {
      await call(context)
      const numeric = rows.every((row) => isNumber(idOf(row)))
      const next =
        Math.max(
          issued,
          rows.reduce((max, row) => Math.max(max, Number(idOf(row)) || 0), 0),
        ) + 1
      issued = next
      const draft: Record<string, unknown> = { ...(isRecord(input) ? input : {}) }
      if (draft[idField] === undefined) draft[idField] = numeric ? next : String(next)
      stamp(draft, true)
      const row = await checked(draft)
      rows = [...rows, row]
      return expand(row)
    },
    update: change,
    async request({ path, values, body, record }, context) {
      const answer = options.requests?.[path]
      if (!answer)
        throw new ServiceFailure(
          serviceError(ServiceErrorKind.notFound, `The in-memory service has no "${path}" in \`requests\`.`, {
            status: 404,
          }),
        )
      const named = path.includes("{id}")
      const row = named ? live().find((entry) => idKey(idOf(entry)) === idKey(values.id)) : undefined
      if (named && row === undefined)
        throw new ServiceFailure(
          serviceError(ServiceErrorKind.notFound, `There is no record ${idKey(values.id)}.`, { status: 404 }),
        )
      const sent = isRecord(body) ? body : {}
      if (row !== undefined && record) {
        return change(idOf(row), answer(sent, structuredClone(row)), context)
      }
      await call(context)
      return structuredClone(answer(sent, row === undefined ? undefined : structuredClone(row)))
    },
    async remove(target, context) {
      await call(context)
      const [only] = target.kind === TargetKind.ids && target.ids.length === 1 ? target.ids : []
      const removed = only === undefined ? undefined : find(only)
      if (only !== undefined && removed !== undefined && stale(removed, context.version)) throw changed(removed)
      const gone = new Set(targetRows(target).map((row) => idKey(idOf(row))))
      if (options.softDelete === true) for (const id of gone) deleted.add(id)
      else rows = rows.filter((row) => !gone.has(idKey(idOf(row))))
    },
    async restore(target, context) {
      await call(context)
      const back =
        target.kind === TargetKind.ids
          ? target.ids.map(idKey)
          : rows
              .filter((row) => deleted.has(idKey(idOf(row))) && matchesFilter(row, target.filter))
              .map((row) => idKey(idOf(row)))
      for (const id of back) deleted.delete(id)
    },
    versionOf,
  }
  return service
}
