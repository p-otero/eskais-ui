import { RelationDenied, RelationKind, RowsMode, ServiceErrorKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { toServiceError } from "../core/errors.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import { valueAt } from "../services/memory-query.ts"
import { assumeType } from "../core/assume.ts"
import type { AnyResource, ColumnDef, Resource } from "./resource-types.ts"
import type { InferOutput, StandardSchema } from "./schema.ts"

export type BelongsTo<Row = unknown> = {
  readonly kind: typeof RelationKind.belongsTo
  /** Never set: it carries the related row's type to `RelationRows`. */
  readonly rowType?: Row
  readonly target: () => AnyResource
  /** The record's field with the related id. */
  readonly key: string
  /** Copied under the relation's name (`customer: { name }`), so they show without a fetch. */
  readonly snapshot?: readonly string[]
  /** Offers to create the missing record from the form's combobox. Default true. */
  readonly create?: boolean
  /** When the session can't read the related resource; by default the id shows. */
  readonly denied?: RelationDenied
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
  readonly label?: string
}

export type ManyToMany<Row = unknown> = {
  readonly kind: typeof RelationKind.manyToMany
  /** Never set: it carries the related row's type to `RelationRows`. */
  readonly rowType?: Row
  readonly target: () => AnyResource
  /** The record's field with the related ids. */
  readonly key: string
  readonly denied?: RelationDenied
}

/** One entry of an embedded list, or the embedded record itself. */
export type EmbeddedRow<Output> = Output extends readonly (infer Entry)[] ? Entry : Output

/**
 * How the record's page shows one of an embedded record's fields, as a table column does: `as`
 * (`ColumnKind.currency`, `number`, `date`…), `currency`, labels and tones.
 */
export type EmbeddedColumn<Row = unknown> = Pick<
  ColumnDef<Row, string>,
  "label" | "as" | "align" | "tones" | "valueLabels" | "values" | "empty" | "cell" | "hidden"
> & {
  key: string
  /** For `ColumnKind.currency`: the ISO 4217 code (`USD`); the locale's `currency` by default. */
  currency?: string
}

export type EmbedsOptions<Output = unknown> = {
  /** The columns the record's page shows, in their order; every field of the schema, as its type reads, by default. */
  readonly columns?: readonly EmbeddedColumn<EmbeddedRow<Output>>[]
}

export type Embeds<Output = unknown> = EmbedsOptions<Output> & {
  readonly kind: typeof RelationKind.embeds
  /** A list schema (`z.array(line)`) stores a list. */
  readonly schema: StandardSchema<unknown, Output>
}

// oxlint-disable-next-line typescript/no-explicit-any -- a relation's row type is only read through the helpers below
export type Relation = BelongsTo<any> | HasMany | ManyToMany<any> | Embeds<any>

export type Relations = Readonly<Record<string, Relation>>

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

export function belongsTo<Row>(
  target: TargetOf<Row>,
  options: Omit<BelongsTo<Row>, "kind" | "target">,
): BelongsTo<Row> {
  return { kind: RelationKind.belongsTo, target, ...options }
}

const byKey = new Map<string, AnyResource>()

/** `defineResource` registers each resource it makes, so relations can name it by its `key`. */
export function registerResource(resource: AnyResource) {
  byKey.set(resource.key, resource)
}

function resourceNamed(key: string): AnyResource {
  const found = byKey.get(key)
  if (!found) throw new Error(`No resource with the key "${key}" has been defined.`)
  return found
}

/**
 * Name the target by its key (`hasMany("orders", …)`) when two resources point at each other: TypeScript can't infer
 * both.
 */
export function hasMany(target: (() => AnyResource) | string, options: Omit<HasMany, "kind" | "target">): HasMany {
  const thunk = isString(target) ? () => resourceNamed(target) : target
  return { kind: RelationKind.hasMany, target: thunk, ...options }
}

export function manyToMany<Row>(
  target: TargetOf<Row>,
  options: Omit<ManyToMany<Row>, "kind" | "target">,
): ManyToMany<Row> {
  return { kind: RelationKind.manyToMany, target, ...options }
}

/**
 * A subdocument, or a list of them, stored in the record. `columns` format them on the record's page as a table's
 * columns: `embeds(z.array(line), { columns: [{ key: "price", as: ColumnKind.currency }] })`.
 */
export function embeds<Schema extends StandardSchema>(
  schema: Schema,
  options: EmbedsOptions<InferOutput<Schema>> = {},
): Embeds<InferOutput<Schema>> {
  // Workaround: `InferOutput` reads the output type back from the same schema the relation keeps.
  return assumeType<Embeds<InferOutput<Schema>>>({ kind: RelationKind.embeds, schema, ...options })
}

/** For `Query.include`: `customer.name` reaches `customer`. */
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

/** The relation whose id field is `key`: `customerId` is `customer`'s. */
export function keyRelation(relations: Relations, key: string): [string, BelongsTo | ManyToMany] | undefined {
  for (const [name, relation] of Object.entries(relations)) {
    if ((relation.kind === RelationKind.belongsTo || relation.kind === RelationKind.manyToMany) && relation.key === key)
      return [name, relation]
  }
  return undefined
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

/**
 * Keeps what the server embedded and reads the rest with one `getMany` per relation, in chunks of `batchSize`, or one
 * `get` per distinct id.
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
    const idsOfRow = (row: T) => idsOf(valueAt(row, relation.key))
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
