import { JsonFormat, JsonType, PagePositionKind, ServiceErrorKind, TargetKind, TotalKind } from "./constants.ts"
import type { CallContext, Page, Query, ResourceService, Target, Version } from "./contracts.ts"
import { ServiceFailure, serviceError } from "./errors.ts"
import { isNumber, isRecord } from "./guards.ts"
import { applyQuery, matchesFilter, matchesSearch, valueAt } from "./memory-query.ts"
import { assumeType } from "./assume.ts"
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
} from "./schema.ts"

type IdOf<T> = T extends { id: infer Id } ? Id : string

export type MemoryServiceOptions<T> = {
  /** The same seed gives the same rows. Default 1. */
  seed?: number
  /** How many rows to generate. Default 50. */
  count?: number
  /** Rows of your own instead of generated ones. */
  rows?: readonly T[]
  /** Generators for some properties, by key: `{ countryId: (rng) => rng.pick(countries.rows()).id }`. */
  generate?: Partial<Record<string, (rng: Rng, index: number) => unknown>>
  /** A delay per call, in ms, or a range: to see the loading states. */
  latency?: number | readonly [min: number, max: number]
  /** The share of calls that fail with a retryable server error: to see the error states. */
  failRate?: number
  /** Keeps a version per row and refuses an update with an old one (conflict). */
  versioned?: boolean
  /** `remove` hides rows instead of deleting them, and `restore` brings them back. */
  softDelete?: boolean
  /** Adds what a server would join on read, like `country` from `countryId`. Never stored. */
  expand?: (row: T) => T
  /** Reads the schema's properties; Zod 4 by default. */
  introspect?: Introspect
  /** The time generated dates count back from. A fixed date by default, so fixtures don't drift. */
  now?: Date
}

/** A `ResourceService` in memory, with its rows readable for fixtures and references. */
export type MemoryService<T, Id> = ResourceService<T, Id> & {
  /** Every live row, unexpanded. */
  rows(): T[]
  /** Restores the generated rows. */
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

function schemaOf<T>(resource: { schema: StandardSchema<unknown, T> } | StandardSchema<unknown, T>) {
  return isStandardSchema(resource) ? resource : resource.schema
}

const deletedKey = "deleted"

/**
 * A `ResourceService` in memory, with rows generated from the schema: emails, names, dates in range, enums. It
 * filters, sorts, pages and searches like a server; for tests, docs, mockups and screens before there's a backend.
 */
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
  let versions = new Map<string, number>()
  const jitter = createRng((options.seed ?? 1) + 1)
  // Workaround: `Id` is the type of the rows' `id`, which TypeScript can't read back from a generic `T`.
  const idOf = (row: T): Id => assumeType<Id>(valueAt(row, "id"))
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
      versions = new Map()
    },
    async list(query: Query<Record<string, unknown>>, context) {
      await call(context)
      const showDeleted = isRecord(query.filter) && query.filter[deletedKey] === true
      const pool = showDeleted ? rows.filter((row) => deleted.has(idKey(idOf(row)))) : live()
      const { [deletedKey]: _deleted, ...filter } = query.filter
      const page: Page<T> = applyQuery(pool.map(expand), { ...query, filter })
      return page
    },
    async count(filter, context) {
      await call(context)
      return live().filter((row) => matchesFilter(expand(row), filter)).length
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
      const next = rows.reduce((max, row) => Math.max(max, Number(idOf(row)) || 0), 0) + 1
      const draft: Record<string, unknown> = { ...(isRecord(input) ? input : {}) }
      if (draft.id === undefined) draft.id = numeric ? next : String(next)
      stamp(draft, true)
      const row = await checked(draft)
      rows = [...rows, row]
      versions.set(idKey(idOf(row)), 1)
      return expand(row)
    },
    async update(id, patch, context) {
      await call(context)
      const current = find(id)
      if (current === undefined || deleted.has(idKey(id))) throw notFound(id)
      const version = versions.get(idKey(id)) ?? 1
      if (options.versioned === true && context.version !== undefined && context.version !== version)
        throw new ServiceFailure(
          serviceError(ServiceErrorKind.conflict, "The record changed since it was read.", {
            status: 409,
            current: expand(current),
          }),
        )
      const draft: Record<string, unknown> = {
        ...(isRecord(current) ? current : {}),
        ...(isRecord(patch) ? patch : {}),
      }
      draft.id = idOf(current)
      stamp(draft, false)
      const row = await checked(draft)
      rows = rows.map((entry) => (idKey(idOf(entry)) === idKey(id) ? row : entry))
      versions.set(idKey(id), version + 1)
      return expand(row)
    },
    async remove(target, context) {
      await call(context)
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
    versionOf: (row): Version | undefined =>
      options.versioned === true ? (versions.get(idKey(idOf(row))) ?? 1) : undefined,
  }
  return service
}
