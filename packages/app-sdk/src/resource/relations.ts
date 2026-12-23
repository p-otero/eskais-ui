import { RelationDenied, RelationKind, RowsMode, ServiceErrorKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { toServiceError } from "../core/errors.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import type { Text } from "../i18n/locale.ts"
import { valueAt } from "../services/memory-query.ts"
import { assumeType } from "../core/assume.ts"
import type { ChildRules } from "../field/field-children.ts"
import type { FieldSaid } from "../field/field-said.ts"
import type { Fields } from "../field/field.ts"
import type { AnyResource } from "./resource-types.ts"
import type { StandardSchema } from "./schema.ts"
import { relatedIdOf } from "./related.ts"
import { resourceNamed } from "./registered.ts"
import { columnThrough, pathsAdded } from "../field/field-through.ts"
import { withChildRules } from "../field/field-child-rules.ts"
import { inlineRows } from "./inline-row-fields.ts"
import { installRelations } from "./relation-support.ts"

/** Gives the engine what reads relations; every field that needs it calls this. */
export const installRelationSupport = () => {
  installRelations({
    includeOf,
    relationsRead,
    resolveRelations,
    withoutStaleRelations,
    columnThrough,
    pathsAdded,
    withChildRules,
    inlineRows,
  })
}

export type BelongsTo = {
  readonly kind: typeof RelationKind.belongsTo
  readonly target: () => AnyResource
  /** The record's field with the related id. */
  readonly key: string
  /** When the session can't read the related resource; by default the id shows. */
  readonly denied?: RelationDenied
  /** The record's field that holds it, when a body sends it under another key (`customer` for `customer_id`). */
  readonly from?: string
  /** The field of the related record that names it; its resource's title by default. */
  readonly show?: string
  /** The backend sends the record under the relation's name, so it's never read apart. */
  readonly carried?: true
}

export type HasMany = {
  readonly kind: typeof RelationKind.hasMany
  readonly target: () => AnyResource
  /** The related records' field with this record's id. */
  readonly foreignKey: string
  /**
   * On the record page: `RowsMode.tab` (default) a tab with its own table and path, `RowsMode.section` its table under
   * the record's values, always in view, and `RowsMode.list` there as a read-only list, for a short log.
   * `RowsMode.inline`: rows edited in the form.
   */
  readonly mode?: RowsMode
  /** Default the related resource's label. */
  readonly label?: Text
  /**
   * For `RowsMode.inline`: the fields each row is edited with, as `lines` takes them, over its resource's own:
   * `{ title: tickets.fields.title, note: text() }`.
   */
  readonly fields?: Fields
  /** Leaves a field out of a row as its values change. */
  readonly hidden?: FieldSaid["hidden"]
  /** Shows a field of a row without letting it change. */
  readonly locked?: FieldSaid["locked"]
}

export type ManyToMany = {
  readonly kind: typeof RelationKind.manyToMany
  readonly target: () => AnyResource
  /** The record's field with the related ids. */
  readonly key: string
  readonly denied?: RelationDenied
  /** The record's field that holds it, when a body sends it under another key (`customer` for `customer_id`). */
  readonly from?: string
  /** The field of the related record that names it; its resource's title by default. */
  readonly show?: string
  /** The backend sends the record under the relation's name, so it's never read apart. */
  readonly carried?: true
}

/** The lines or the group a record holds: read with it, never apart. */
export type Embeds = {
  readonly kind: typeof RelationKind.embeds
  /** A list schema stores a list. */
  readonly schema: StandardSchema
}

export type Relation = BelongsTo | HasMany | ManyToMany | Embeds

export type Relations = Readonly<Record<string, Relation>>

/**
 * The records that point back at this one, by their `foreignKey`. Name the target by its key (`hasMany("orders", …)`)
 * when two resources point at each other: TypeScript can't infer both.
 */
export function hasMany<const Fs extends Fields = Fields>(
  target: (() => AnyResource) | string,
  options: Omit<HasMany, "kind" | "target" | "fields" | "hidden" | "locked"> & {
    readonly fields?: Fs
  } & ChildRules<Fs>,
): HasMany {
  installRelationSupport()
  const thunk = isString(target) ? () => resourceNamed(target) : target
  return { kind: RelationKind.hasMany, target: thunk, ...options }
}

function relationWithId(relations: Relations, key: string): [string, BelongsTo | ManyToMany] | undefined {
  for (const [name, relation] of Object.entries(relations)) {
    if (
      (relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany) &&
      (relation.key === key || relation.from === key)
    )
      return [name, relation]
  }
  return undefined
}

const isCarried = (relation: Relation) => "carried" in relation && relation.carried === true

const isPastCopy = (relation: Relation, path: string) =>
  path !== "" && path !== "id" && !("show" in relation && relation.show === path)

/** For `Query.include`: `customer.name` reaches `customer`. A record the backend sends with the row needs no asking. */
export function includeOf(relations: Relations, paths: readonly string[]): string[] {
  const found = new Set<string>()
  for (const path of paths) {
    const [head = "", ...rest] = path.split(".")
    const name = relations[head] ? head : relationWithId(relations, head)?.[0]
    const relation = name === undefined ? undefined : relations[name]
    if (name === undefined || relation === undefined || relation.kind === RelationKind.embeds) continue
    if (!isCarried(relation) || isPastCopy(relation, rest.join("."))) found.add(name)
  }
  return [...found]
}

function relationsAlong(relations: Relations, path: string): string[] {
  const [head = "", ...rest] = path.split(".")
  const name = relations[head] ? head : relationWithId(relations, head)?.[0]
  const relation = name === undefined ? undefined : relations[name]
  if (name === undefined || relation === undefined || relation.kind === RelationKind.embeds) return []
  if (rest.length === 0) return [name]
  return [name, ...relationsAlong(relation.target().relations, rest.join(".")).map((under) => `${name}.${under}`)]
}

/**
 * The relations `paths` read, however deep, for the key a read is cached under: `customer.country.name` reads
 * `customer` and `customer.country`, so a list that only read the customer is read again for it.
 */
export function relationsRead(relations: Relations, paths: readonly string[]): string[] {
  const own = new Set(includeOf(relations, paths))
  const all = paths.flatMap((path) => relationsAlong(relations, path))
  return [...new Set(all.filter((name) => own.has(name.split(".")[0] ?? name)))].toSorted()
}

/** Lists of at most `size` ids; one list without a positive `size`. */
export function chunkIds<Id>(ids: readonly Id[], size: number | undefined): Id[][] {
  const step = size === undefined || size <= 0 ? Math.max(1, ids.length) : size
  const chunks: Id[][] = []
  for (let start = 0; start < ids.length; start += step) chunks.push(ids.slice(start, start + step))
  return chunks
}

export type RelationContext = CallContext & {
  /** A record already at hand is never fetched again. */
  known?: (resource: AnyResource, id: string) => unknown
  /** Called with every record fetched. */
  seed?: (resource: AnyResource, record: unknown) => void
  /** Called once per resource read one id at a time, for lack of `getMany`. */
  warn?: (message: string) => void
  /** A refused resource is never fetched. */
  canRead?: (resource: AnyResource) => boolean
  /** A refused record is left out, as if it were missing. */
  canReadRow?: (resource: AnyResource, record: unknown) => boolean
  /** On a server, the service that answers there rather than its HTTP client. */
  serviceOf?: (resource: AnyResource) => AnyResource["service"]
}

const isId = (value: unknown): value is string | number => isString(value) || isNumber(value)

function idsOf(value: unknown): string[] {
  const list: readonly unknown[] = Array.isArray(value) ? value : [value]
  return list.filter(isId).map(String)
}

function needsOf(relations: Relations, paths: readonly string[]) {
  const needs = new Map<string, Set<string>>()
  for (const path of paths) {
    const [head = "", ...rest] = path.split(".")
    const name = relations[head] ? head : relationWithId(relations, head)?.[0]
    if (name === undefined) continue
    const relation = relations[name]
    if (!relation || relation.kind === RelationKind.embeds || relation.kind === RelationKind.hasMany) continue
    const fields = needs.get(name) ?? new Set<string>()
    if (rest.length > 0) fields.add(rest.join("."))
    needs.set(name, fields)
  }
  return needs
}

async function fetchAll(target: AnyResource, ids: readonly string[], context: RelationContext) {
  const found = new Map<string, unknown>()
  const missing: string[] = []
  for (const id of ids) {
    const known = context.known?.(target, id)
    if (known === undefined) missing.push(id)
    else found.set(id, known)
  }
  if (missing.length === 0) return found
  const parsed: unknown[] = missing.map((id): unknown => target.parseId(id))
  const call = { signal: context.signal, session: context.session }
  let records: unknown[]
  const service = context.serviceOf?.(target) ?? target.service
  const getMany = service.getMany
  if (getMany) {
    // Perf: one request per chunk of ids, never one per row.
    const chunks = chunkIds(parsed, service.capabilities.batchSize)
    const pages: unknown[][] = await Promise.all(chunks.map((chunk) => getMany.call(service, chunk, call)))
    records = pages.flat()
  } else {
    context.warn?.(
      `"${target.key}" has no getMany, so ${String(missing.length)} records were read one by one; add getMany to read them in one request.`,
    )
    // Spec: as with `getMany`, a related record that no longer exists is left out; any other failure fails the read.
    const settled = await Promise.allSettled(parsed.map((id): Promise<unknown> => service.get(id, call)))
    records = settled.flatMap((result) => {
      if (result.status === "fulfilled") return [result.value]
      if (toServiceError(result.reason).kind === ServiceErrorKind.notFound) return []
      throw result.reason
    })
  }
  for (const record of records) {
    if (context.canReadRow?.(target, record) === false) continue
    const id = target.idKey(target.idOf(record))
    found.set(id, record)
    context.seed?.(target, record)
  }
  return found
}

function brings(record: unknown, path: string, relations: Relations): boolean {
  if (!isRecord(record)) return false
  const [head = ""] = path.split(".")
  if (record[head] !== undefined) return true
  // Spec: one of its own relations counts as brought by the id that finds it.
  const relation = relations[head]
  return (
    relation?.kind === RelationKind.belongsTo &&
    [relation.from ?? relation.key].some((key) => record[key] !== undefined)
  )
}

/**
 * Keeps what the row brings and reads the rest with one `getMany` per relation, in chunks of `batchSize`, or one `get`
 * per distinct id. A row's copy of the related record may be a part of it (`customer: { id, name }`): the record is
 * read once some path asks for more.
 */
export async function resolveRelations<T>(
  resource: { readonly relations: Relations },
  rows: readonly T[],
  paths: readonly string[],
  context: RelationContext,
): Promise<T[]> {
  const needs = needsOf(resource.relations, paths)
  let result: T[] = [...rows]
  for (const [name, fields] of needs) {
    const relation = resource.relations[name]
    if (!relation || (relation.kind !== RelationKind.belongsTo && relation.kind !== RelationKind.manyToMany)) continue
    const target = relation.target()
    if (context.canRead?.(target) === false) continue
    const isMany = relation.kind === RelationKind.manyToMany
    const heldBy = (row: T): readonly unknown[] => {
      const held = valueAt(row, name)
      return Array.isArray(held) ? held : isRecord(held) ? [held] : []
    }
    const isWhole = (record: unknown) => [...fields].every((path) => brings(record, path, target.relations))
    const idsOfRow = (row: T) => idsOf(relatedIdOf(relation, row))
    const isCovered = (row: T) => {
      const held = heldBy(row)
      return (isMany ? Array.isArray(valueAt(row, name)) : held.length > 0) && held.every(isWhole)
    }
    const wanted = [...new Set(result.filter((row) => !isCovered(row)).flatMap(idsOfRow))]
    // oxlint-disable-next-line no-await-in-loop -- each relation's batch is one request; relations go one after another
    const read = wanted.length === 0 ? new Map<string, unknown>() : await fetchAll(target, wanted, context)
    const recordsOf = (row: T): readonly unknown[] => {
      const held = heldBy(row)
      if (read.size === 0) return held
      if (!isMany && held.length > 0) {
        const fetched = read.get(idsOfRow(row)[0] ?? "")
        return held.map((copy) => (isRecord(fetched) ? Object.assign({}, copy, fetched) : copy))
      }
      const copies = new Map(held.map((copy) => [String(target.idOf(copy)), copy]))
      return idsOfRow(row).flatMap((id) => read.get(id) ?? copies.get(id) ?? [])
    }
    const found = result.map(recordsOf)
    const nested = [...fields].filter((path) => path.includes("."))
    // oxlint-disable-next-line no-await-in-loop -- a nested relation needs the records this one just read
    const deep = nested.length === 0 ? found.flat() : await resolveRelations(target, found.flat(), nested, context)
    let next = 0
    result = result.map((row, index) => {
      const count = found[index]?.length ?? 0
      const own = deep.slice(next, next + count)
      next += count
      if ((isCovered(row) && nested.length === 0) || (count === 0 && !(isMany && idsOfRow(row).length > 0))) return row
      // Workaround: the row gains its relation under its name, as its field types it.
      return assumeType<T>({ ...(isRecord(row) ? row : {}), [name]: isMany ? own : own[0] })
    })
  }
  return result
}

/**
 * `after` without the related records its new ids left behind: a row whose `customerId` changed keeps no `customer`
 * of the old one, unless `after` brought its own. The next read embeds the new record.
 */
export function withoutStaleRelations<T>(relations: Relations, before: unknown, after: T): T {
  if (!isRecord(before) || !isRecord(after)) return after
  const stale = Object.entries(relations).flatMap(([name, relation]) =>
    (relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany) &&
    after[name] !== undefined &&
    after[name] === before[name] &&
    idsOf(after[relation.key]).join() !== idsOf(before[relation.key]).join()
      ? [name]
      : [],
  )
  return stale.length === 0
    ? after
    : Object.assign({}, after, Object.fromEntries(stale.map((name) => [name, undefined])))
}

export type ChildChanges = { create: Record<string, unknown>[]; update: Record<string, unknown>[]; remove: unknown[] }

/** New rows have no id; `remove` holds the stored ids left out of `rows`. */
export function childChanges(
  rows: readonly Record<string, unknown>[],
  previous: readonly Record<string, unknown>[],
  idOf: (row: Record<string, unknown>) => unknown,
): ChildChanges {
  const before = new Map(previous.map((row) => [String(idOf(row)), row]))
  const kept = new Set<string>()
  const create: Record<string, unknown>[] = []
  const update: Record<string, unknown>[] = []
  for (const row of rows) {
    const id = idOf(row)
    if (id === undefined || id === null || id === "") {
      create.push(row)
      continue
    }
    kept.add(String(id))
    const old = before.get(String(id))
    if (!old || JSON.stringify(old) !== JSON.stringify({ ...old, ...row })) update.push(row)
  }
  const remove = previous.filter((row) => !kept.has(String(idOf(row)))).map(idOf)
  return { create, update, remove }
}
