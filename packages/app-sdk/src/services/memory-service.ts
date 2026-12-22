import {
  ErrorReason,
  JsonFormat,
  PagePositionKind,
  ServiceErrorKind,
  TargetKind,
  TotalKind,
} from "../core/constants.ts"
import type { CallContext, Page, Query, Target, Version, WritableService } from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isNumber, isRecord } from "../core/guards.ts"
import { fixedNow, generateObject, type RowGenerators } from "./memory-rows.ts"
import { applyQuery, matchesFilter, matchesSearch, valueAt } from "./memory-query.ts"
import { withCopies, withSentIds } from "./memory-relations.ts"
import type { Relations } from "../resource/relations.ts"
import { assumeType } from "../core/assume.ts"
import { createRng } from "./rng.ts"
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

type Shaped =
  | StandardSchema<unknown, Record<string, unknown>>
  | { schema: StandardSchema<unknown, Record<string, unknown>> }

type IdOf<T> = T extends { id: infer Id } ? Id : string

/** `Given` is a row as `rows` writes it, which the functions get: its status is one of theirs, not any text. */
export type MemoryServiceOptions<T, Given = T> = {
  /** Default 1. */
  seed?: number
  /** Default 50. */
  count?: number
  rows?: readonly T[]
  generate?: RowGenerators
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
  expand?: (row: Given) => T
  introspect?: Introspect
  /** A fixed date by default. */
  now?: Date
  /** The field with each record's id when it isn't `"id"`, for a service no resource holds: a resource says its own. */
  idField?: string
  /**
   * What a page says over every row that matches its filter and search, for a resource with a `summary`:
   * `(rows) => ({ amount: sumOf(rows) })`.
   */
  summary?: (rows: readonly Given[], query: Query<Record<string, unknown>>) => unknown
  /** The endpoints the actions' `request`s call, by their path: `{ "{id}/approve": () => ({ status: "approved" }) }`. */
  requests?: Readonly<Record<string, MemoryRequest<Given>>>
}

/**
 * What an endpoint of the backend would do, for an action's `request`: with a row, the changes it saves (the answer is
 * the record with them); without one, or for a request with `returns`, the answer itself. Throw a `ServiceFailure` to
 * refuse it.
 */
export type MemoryRequest<T> = (body: Readonly<Record<string, unknown>>, row: T | undefined) => unknown

export type MemoryService<T, Id> = WritableService<T, Id> & {
  rows(): T[]
  reset(): void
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

type Plain<V> = V extends readonly (infer Entry)[]
  ? Plain<Entry>[]
  : V extends object
    ? { -readonly [K in keyof V]: Plain<V[K]> }
    : V

type Widened<V> = V extends string
  ? string
  : V extends number
    ? number
    : V extends boolean
      ? boolean
      : V extends readonly (infer Entry)[]
        ? Widened<Entry>[]
        : V extends object
          ? { -readonly [K in keyof V]: Widened<V[K]> }
          : V

type GivenOf<R> = [R] extends [never] ? Record<string, unknown> : Plain<R>

type RowOf<R> = [R] extends [never] ? Record<string, unknown> : Widened<R>

/** A service in memory written in a resource, whose rows `defineResource` checks against its fields. */
export type RowsInMemory<R> = MemoryService<RowOf<R>, IdOf<RowOf<R>>> & {
  /** By type only. */
  readonly "~rows"?: Plain<R>
}

/**
 * A backend in memory, for a demo or a test: `service: memoryService({ rows })` holds the records the resource's fields
 * say. A schema first is for one that no resource holds yet.
 */
export function memoryService<const R extends object = never>(
  options?: Omit<MemoryServiceOptions<RowOf<NoInfer<R>>, GivenOf<NoInfer<R>>>, "rows"> & { rows?: readonly R[] },
): RowsInMemory<R>
export function memoryService<T, Id = IdOf<T>>(options?: MemoryServiceOptions<NoInfer<T>>): MemoryService<T, Id>
export function memoryService<T, Id = IdOf<T>>(
  resource: StandardSchema<unknown, T> | { schema: StandardSchema<unknown, T> },
  options?: MemoryServiceOptions<NoInfer<T>>,
): MemoryService<T, Id>
export function memoryService(
  first?: Shaped | MemoryServiceOptions<Record<string, unknown>>,
  second?: MemoryServiceOptions<Record<string, unknown>>,
): unknown {
  if (first === undefined) return inMemory(undefined, {})
  return isStandardSchema(first) || "schema" in first
    ? inMemory(schemaOf(first), second ?? {})
    : inMemory(undefined, first)
}

function inMemory<T, Id>(
  given: StandardSchema<unknown, T> | undefined,
  options: MemoryServiceOptions<T>,
): MemoryService<T, Id> {
  let schema = given
  let idField: string | undefined = options.idField ?? "id"
  let readId = (row: T): unknown => valueAt(row, options.idField ?? "id")
  // Workaround: `Id` is the type of the rows' `id`, which TypeScript can't read back from a generic `T`.
  const idOf = (row: T): Id => assumeType<Id>(readId(row))
  let relations: Relations = {}
  const matches = (row: T, filter: unknown) => matchesFilter(withSentIds(relations, row), filter)
  const now = options.now ?? fixedNow
  const shape = () => {
    if (schema === undefined)
      throw new TypeError("memoryService makes and checks its rows by a resource's fields: write it in a resource.")
    return schema
  }
  let known: readonly SchemaProperty[] | undefined
  const properties = () => {
    known ??= schema === undefined ? [] : ((options.introspect ?? zodIntrospect)(schema) ?? [])
    return known
  }
  const make = (): T[] => {
    if (options.rows) return options.rows.map((row) => structuredClone(row))
    shape()
    const rng = createRng(options.seed ?? 1)
    const generators = options.generate
    const made: T[] = []
    for (let index = 0; index < (options.count ?? 50); index++) {
      // Workaround: a row generated from the schema's own JSON Schema is a T by construction; validating it would be async.
      made.push(assumeType<T>(generateObject(properties(), rng, index, now, generators)))
    }
    return made
  }
  let stored: T[] | undefined
  // Spec: the rows are made on the first call, once a resource has said what they are.
  const rows = () => (stored ??= make())
  let deleted = new Set<string>()
  // Spec: an id is taken before the row is validated, so creates that overlap never share one.
  let issued = 0
  const jitter = createRng((options.seed ?? 1) + 1)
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

  const live = () => rows().filter((row) => !deleted.has(idKey(idOf(row))))
  const find = (id: Id) => rows().find((row) => idKey(idOf(row)) === idKey(id))
  const notFound = (id: Id) =>
    new ServiceFailure(serviceError(ServiceErrorKind.notFound, `There is no record ${idKey(id)}.`, { status: 404 }))

  const versionKeys = (row: T) => {
    if (properties().length > 0) return properties().map((property) => property.key)
    const held = find(idOf(row)) ?? row
    return isRecord(held) ? Object.keys(held) : []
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
    const result = await validate(shape(), value)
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
    for (const property of properties()) {
      if (property.format !== JsonFormat.dateTime) continue
      if (property.key === "updatedAt" || (created && property.key === "createdAt")) row[property.key] = at
    }
  }

  function targetRows(target: Target<Id, unknown>) {
    if (target.kind === TargetKind.ids) {
      const wanted = new Set(target.ids.map(idKey))
      return rows().filter((row) => wanted.has(idKey(idOf(row))))
    }
    const except = new Set(target.except.map(idKey))
    return live().filter(
      (row) => matches(row, target.filter) && matchesSearch(row, target.search) && !except.has(idKey(idOf(row))),
    )
  }

  async function change(id: Id, patch: unknown, context: Parameters<WritableService<T, Id>["update"]>[2]): Promise<T> {
    await call(context)
    const current = find(id)
    if (current === undefined || deleted.has(idKey(id))) throw notFound(id)
    if (stale(current, context.version)) throw changed(current)
    const draft: Record<string, unknown> = {
      ...(isRecord(current) ? current : {}),
      ...(isRecord(patch) ? await withCopies(relations, patch, { context, current, whole: given !== undefined }) : {}),
    }
    if (idField !== undefined) draft[idField] = idOf(current)
    stamp(draft, false)
    const row = await checked(draft)
    stored = rows().map((entry) => (idKey(idOf(entry)) === idKey(id) ? row : entry))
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
    serves(record) {
      relations = record.relations
      if (schema === undefined) {
        schema = record.schema
        known = undefined
      }
      if (options.idField !== undefined) return
      idField = record.idField
      readId = record.idOf
    },
    rows: () => live().map((row) => structuredClone(row)),
    reset() {
      stored = undefined
      deleted = new Set()
      issued = 0
    },
    async list(query: Query<Record<string, unknown>>, context) {
      await call(context)
      const showDeleted = isRecord(query.filter) && query.filter[deletedKey] === true
      const pool = showDeleted ? rows().filter((row) => deleted.has(idKey(idOf(row)))) : live()
      const { [deletedKey]: _deleted, ...filter } = query.filter
      const shown = pool.map(expand).filter((row) => matches(row, filter))
      const page: Page<T> = applyQuery(shown, { ...query, filter: {} })
      if (!options.summary) return page
      const matching = shown.filter((row) => matchesSearch(row, query.search))
      return { ...page, summary: options.summary(matching, { ...query, filter }) }
    },
    async count(filter, context) {
      await call(context)
      return live()
        .map(expand)
        .filter((row) => matches(row, filter) && matchesSearch(row, context.search)).length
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
      const numeric = rows().every((row) => isNumber(idOf(row)))
      const next =
        Math.max(
          issued,
          rows().reduce((max, row) => Math.max(max, Number(idOf(row)) || 0), 0),
        ) + 1
      issued = next
      const draft = await withCopies(relations, isRecord(input) ? input : {}, {
        context,
        whole: given !== undefined,
      })
      if (idField !== undefined && draft[idField] === undefined) draft[idField] = numeric ? next : String(next)
      stamp(draft, true)
      const row = await checked(draft)
      stored = [...rows(), row]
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
      else stored = rows().filter((row) => !gone.has(idKey(idOf(row))))
    },
    async restore(target, context) {
      await call(context)
      const back =
        target.kind === TargetKind.ids
          ? target.ids.map(idKey)
          : rows()
              .filter((row) => deleted.has(idKey(idOf(row))) && matches(row, target.filter))
              .map((row) => idKey(idOf(row)))
      for (const id of back) deleted.delete(id)
    },
    versionOf,
  }
  return service
}
