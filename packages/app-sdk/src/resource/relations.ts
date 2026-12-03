import { RelationDenied, RelationKind, RowsMode } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import { assumeType } from "../core/assume.ts"
import type { AnyResource, Resource } from "./resource-types.ts"
import type { InferOutput, StandardSchema } from "./schema.ts"

export type BelongsTo<Row = unknown> = {
  readonly kind: typeof RelationKind.belongsTo
  /** Never set: carries the related row's type to `RelationRows`. */
  readonly rowType?: Row
  readonly target: () => AnyResource
  /** The record's field with the related id, like `customerId`. */
  readonly key: string
  /** Fields the record keeps a copy of under the relation's name (`customer: { name }`): shown without a fetch. */
  readonly snapshot?: readonly string[]
  /** Offers to create the missing record from the form's combobox. Default true. */
  readonly create?: boolean
  /** When the session can't read the related resource: show the id (default) or hide the column. */
  readonly denied?: RelationDenied
}

export type HasMany = {
  readonly kind: typeof RelationKind.hasMany
  readonly target: () => AnyResource
  /** The related records' field with this record's id, like `orderId`. */
  readonly foreignKey: string
  /** `RowsMode.tab` (default): a tab with its own table and path; `RowsMode.inline`: rows edited in the form. */
  readonly mode?: RowsMode
  /** The tab's label; the related resource's by default. */
  readonly label?: string
}

export type ManyToMany<Row = unknown> = {
  readonly kind: typeof RelationKind.manyToMany
  /** Never set: carries the related row's type to `RelationRows`. */
  readonly rowType?: Row
  readonly target: () => AnyResource
  /** The record's field with the related ids, like `tagIds`. */
  readonly key: string
  readonly denied?: RelationDenied
}

export type Embeds<Output = unknown> = {
  readonly kind: typeof RelationKind.embeds
  /** A subdocument's schema, or a list of them (`z.array(line)`), stored inside the record. */
  readonly schema: StandardSchema<unknown, Output>
}

// oxlint-disable-next-line typescript/no-explicit-any -- a relation's row type is only read through the helpers below
export type Relation = BelongsTo<any> | HasMany | ManyToMany<any> | Embeds<any>

export type Relations = Readonly<Record<string, Relation>>

/** What each relation adds to a row once resolved: the related record, its list, or the subdocument. */
export type RelationRows<R> = string extends keyof R ? unknown : RelationRowsOf<R>

type RelationRowsOf<R> = {
  [Name in keyof R]?: R[Name] extends BelongsTo<infer Row>
    ? Row
    : R[Name] extends ManyToMany<infer Row>
      ? readonly Row[]
      : R[Name] extends Embeds<infer Output>
        ? Output
        : readonly unknown[]
}

// oxlint-disable-next-line typescript/no-explicit-any -- the related resource's id and filter types don't matter to the relation
type TargetOf<Row> = () => Resource<Row, any, any>

/** This record points at one other: `customer: belongsTo(() => customers, { key: "customerId" })`. */
export function belongsTo<Row>(
  target: TargetOf<Row>,
  options: Omit<BelongsTo<Row>, "kind" | "target">,
): BelongsTo<Row> {
  return { kind: RelationKind.belongsTo, target, ...options }
}

const byKey = new Map<string, AnyResource>()

/** Lets relations name a resource by its `key`; `defineResource` registers each one it makes. */
export function registerResource(resource: AnyResource) {
  byKey.set(resource.key, resource)
}

function resourceNamed(key: string): AnyResource {
  const found = byKey.get(key)
  if (!found) throw new Error(`No resource with the key "${key}" has been defined.`)
  return found
}

/**
 * Other records point at this one: `lines: hasMany(() => orderLines, { foreignKey: "orderId" })`. When the two
 * resources point at each other (customers have orders, an order has a customer), name it by its key,
 * `hasMany("orders", …)`: TypeScript can't infer two resources' types from each other.
 */
export function hasMany(target: (() => AnyResource) | string, options: Omit<HasMany, "kind" | "target">): HasMany {
  const thunk = isString(target) ? () => resourceNamed(target) : target
  return { kind: RelationKind.hasMany, target: thunk, ...options }
}

/** This record keeps a list of ids of others: `tags: manyToMany(() => tags, { key: "tagIds" })`. */
export function manyToMany<Row>(
  target: TargetOf<Row>,
  options: Omit<ManyToMany<Row>, "kind" | "target">,
): ManyToMany<Row> {
  return { kind: RelationKind.manyToMany, target, ...options }
}

/** A subdocument, or a list of them, stored inside the record: `address: embeds(addressSchema)`. */
export function embeds<Schema extends StandardSchema>(schema: Schema): Embeds<InferOutput<Schema>> {
  // Workaround: `InferOutput` reads the output type back from the same schema the relation keeps.
  return assumeType<Embeds<InferOutput<Schema>>>({ kind: RelationKind.embeds, schema })
}

/** The relations a set of paths reaches (`customer.name` reaches `customer`), for `Query.include`. */
export function includeOf(relations: Relations, paths: readonly string[]): string[] {
  const found = new Set<string>()
  for (const path of paths) {
    const [head = ""] = path.split(".")
    const relation = relations[head] ?? keyRelation(relations, head)?.[1]
    const name = relations[head] ? head : keyRelation(relations, head)?.[0]
    if (relation && name !== undefined && relation.kind !== RelationKind.embeds) found.add(name)
  }
  return [...found]
}

/** The `belongsTo` or `manyToMany` whose id field is `key` (`customerId` is `customer`'s). */
export function keyRelation(relations: Relations, key: string): [string, BelongsTo | ManyToMany] | undefined {
  for (const [name, relation] of Object.entries(relations)) {
    if ((relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany) && relation.key === key)
      return [name, relation]
  }
  return undefined
}

/** Splits `ids` into lists of at most `size`: Firestore's `in` takes 30, DynamoDB's BatchGetItem 100. */
export function chunkIds<Id>(ids: readonly Id[], size: number | undefined): Id[][] {
  const step = size === undefined || size <= 0 ? Math.max(1, ids.length) : size
  const chunks: Id[][] = []
  for (let start = 0; start < ids.length; start += step) chunks.push(ids.slice(start, start + step))
  return chunks
}

export type RelationContext = CallContext & {
  /** A record already at hand (a cache), by resource and id; it isn't fetched again. */
  known?: (resource: AnyResource, id: string) => unknown
  /** Every record fetched, to seed a detail cache. */
  seed?: (resource: AnyResource, record: unknown) => void
  /** Told once per resource that has no `getMany` and was read one id at a time. */
  warn?: (message: string) => void
  /** Whether the session may read a related resource; a refused one is never fetched. */
  canRead?: (resource: AnyResource) => boolean
  /** The service to read a related resource through: on a server, the one that answers there, not its HTTP client. */
  serviceOf?: (resource: AnyResource) => AnyResource["service"]
}

const isId = (value: unknown): value is string | number => isString(value) || isNumber(value)

function needsOf(relations: Relations, paths: readonly string[]) {
  const needs = new Map<string, Set<string>>()
  for (const path of paths) {
    const [head = "", ...rest] = path.split(".")
    const name = relations[head] ? head : keyRelation(relations, head)?.[0]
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
    records = await Promise.all(parsed.map((id): Promise<unknown> => service.get(id, call)))
  }
  for (const record of records) {
    const id = target.idKey(target.idOf(record))
    found.set(id, record)
    context.seed?.(target, record)
  }
  return found
}

/**
 * Adds related records to rows, never one request per row: what the server embedded (or a `snapshot` that has every
 * field asked) stays; the rest is read with one `getMany` per relation, in chunks of the service's `batchSize`, or
 * one `get` per distinct id when there's no `getMany`. Paths reach through relations (`customer.country.name`).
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
    const snapshot = relation.kind === RelationKind.belongsTo ? relation.snapshot : undefined
    const covered = (row: T) => {
      const present = valueAt(row, name)
      if (present === undefined || present === null) return false
      if (snapshot === undefined) return true
      return [...fields].every((field) => snapshot.includes(field.split(".")[0] ?? field))
    }
    const idsOfRow = (row: T): string[] => {
      const raw = valueAt(row, relation.key)
      const list: readonly unknown[] = Array.isArray(raw) ? raw : [raw]
      return list.filter(isId).map(String)
    }
    const wanted = [...new Set(result.filter((row) => !covered(row)).flatMap(idsOfRow))]
    // oxlint-disable-next-line no-await-in-loop -- each relation's batch is one request; relations go one after another
    const records = wanted.length === 0 ? new Map<string, unknown>() : await fetchAll(target, wanted, context)
    const nested = [...fields].filter((field) => field.includes("."))
    if (nested.length > 0 && records.size > 0) {
      const values = [...records.values()]
      // oxlint-disable-next-line no-await-in-loop -- a nested relation needs the records this one just read
      const deeper = await resolveRelations(target, values, nested, context)
      for (const record of deeper) records.set(target.idKey(target.idOf(record)), record)
    }
    result = result.map((row) => {
      if (covered(row) && nested.length === 0) return row
      const ids = idsOfRow(row)
      if (ids.length === 0) return row
      const present = valueAt(row, name)
      const fetched = records.get(ids[0] ?? "")
      const value =
        relation.kind === RelationKind.manyToMany
          ? ids.flatMap((id) => (records.has(id) ? [records.get(id)] : []))
          : { ...(isRecord(present) ? present : {}), ...(isRecord(fetched) ? fetched : {}) }
      // Workaround: the row gains its relation under its name, as `RelationRows` types it.
      return assumeType<T>({ ...(isRecord(row) ? row : {}), [name]: value })
    })
  }
  return result
}

/** A resource's records that `hasMany` rows belong to, saved with it: created, changed and removed by id. */
export type ChildChanges = { create: Record<string, unknown>[]; update: Record<string, unknown>[]; remove: unknown[] }

/** What to send so the stored children become `rows`: new ones (no id), changed ones, and the ids left out. */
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
