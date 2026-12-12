import type { Column, SQL, Table } from "drizzle-orm"

import {
  CursorDirection,
  ErrorReason,
  PagePositionKind,
  RelationKind,
  ServiceErrorKind,
  SortDirection,
  TargetKind,
  TotalKind,
} from "../core/constants.ts"
import {
  isPagePosition,
  type CallContext,
  type Page,
  type Query,
  type ResourceService,
  type SortSpec,
  type Target,
  type Version,
} from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { assumeType } from "../core/assume.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { MessageValues } from "../i18n/format.ts"
import { tenantOf } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { isUniqueViolation } from "./drizzle-errors.ts"
import type { DrizzleInclude, DrizzleResourceOptions } from "./drizzle-types.ts"
import {
  columnValue,
  decodeCursor,
  encodeCursor,
  keysetCondition,
  orderOf,
  searchCondition,
  valueCondition,
  DataType,
  type Columns,
} from "./drizzle-where.ts"

type Row = Record<string, unknown>
type IdOf<R> = R extends { id: infer Id } ? Id : string | number
type Filter = Record<string, unknown>

export type DrizzleService<R, Id> = ResourceService<R, Id, Filter, Partial<R>, Partial<R>>

const deletedKey = "deleted"

const said = (key: string, values?: MessageValues) => packageText(`handler.${key}`, values)

function fail(kind: ServiceErrorKind, message: string, extra: Parameters<typeof serviceError>[2] = {}): never {
  throw new ServiceFailure(serviceError(kind, message, extra))
}

// Spec: `"3"`, `W/"3"` and `3` name the same version.
const bareVersion = (version: Version) =>
  String(version)
    .replace(/^W\//u, "")
    .replace(/^"(.*)"$/u, "$1")

const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRecord) : [])

/**
 * A `ResourceService` over a Drizzle table, for `resourceHandler` on the server: lists with the resource's filters,
 * search, sort and either a page or a keyset cursor, reads, creates, updates and deletes with an optional version
 * column (the `ETag`), soft delete and restore, a tenant column every call is scoped to, and `include`d relations.
 * Filters and sorts take the table's columns only, so a list never reads a column by a name the client made up.
 */
export function drizzleResource<T extends Table, Id = IdOf<T["$inferSelect"]>>(
  table: T,
  options: DrizzleResourceOptions<T["$inferSelect"]>,
): DrizzleService<T["$inferSelect"], Id> {
  type R = T["$inferSelect"]
  const { db, orm } = options
  const columns: Columns = orm.getTableColumns(table)
  const idKey = options.id ?? "id"
  const column = (key: string): Column => {
    const found = columns[key]
    if (found === undefined) fail(ServiceErrorKind.validation, said("notAFilter", { key }))
    return found
  }
  const idColumn = column(idKey)
  const searchColumns = (
    options.search ?? Object.keys(columns).filter((key) => columns[key]!.dataType === DataType.string)
  ).map(column)
  const versionKey = options.version
  const versionColumn = versionKey === undefined ? undefined : column(versionKey)
  const softKey = options.softDelete
  const softColumn = softKey === undefined ? undefined : column(softKey)
  const tenantKey = options.tenant?.column
  const tenantColumn = tenantKey === undefined ? undefined : column(tenantKey)
  const maxPageSize = options.maxPageSize ?? 100

  // Workaround: a row read from `table` is its `$inferSelect`; the dialect-free builders return untyped rows.
  const typed = (row: Row): R => assumeType<R>(row)
  const versionOf = (row: R): Version | undefined => {
    const record: unknown = row
    if (versionKey === undefined || !isRecord(record)) return undefined
    const value = record[versionKey]
    if (value instanceof Date) return value.toISOString()
    return isNumber(value) || isString(value) ? value : undefined
  }

  function tenantIn(context: CallContext): string | undefined {
    if (options.tenant === undefined) return undefined
    const id = (options.tenant.of ?? ((session: Session | undefined) => tenantOf(session)))(context.session)
    if (id === undefined) fail(ServiceErrorKind.forbidden, packageText("tenant.none"))
    return id
  }

  function softDeleted(deleted: boolean): SQL | undefined {
    if (softColumn === undefined) return undefined
    const live =
      softColumn.dataType === DataType.boolean
        ? orm.or(orm.isNull(softColumn), orm.eq(softColumn, false))
        : orm.isNull(softColumn)
    return deleted ? orm.not(live ?? orm.isNull(softColumn)) : live
  }

  function scope(context: CallContext, deleted = false): SQL | undefined {
    const tenant = tenantIn(context)
    return orm.and(
      tenantColumn === undefined || tenant === undefined ? undefined : orm.eq(tenantColumn, tenant),
      softDeleted(deleted),
    )
  }

  function filterCondition(filter: unknown): SQL | undefined {
    if (!isRecord(filter)) return undefined
    return orm.and(
      ...Object.entries(filter)
        .filter(([key]) => !key.startsWith("$") && key !== deletedKey)
        .map(([key, value]) => valueCondition(orm, column(key), value)),
    )
  }

  const matching = (filter: unknown, search: string | undefined) =>
    orm.and(filterCondition(filter), searchCondition(orm, searchColumns, search))

  const isDeletedFilter = (filter: unknown) =>
    softColumn !== undefined && isRecord(filter) && filter[deletedKey] === true

  function sortOf(sort: readonly SortSpec[]): SortSpec[] {
    for (const spec of sort)
      if (columns[spec.field] === undefined) fail(ServiceErrorKind.validation, said("notASort", { key: spec.field }))
    return sort.some((spec) => spec.field === idKey)
      ? [...sort]
      : [...sort, { field: idKey, direction: SortDirection.asc }]
  }

  async function guard<V>(run: () => Promise<V>): Promise<V> {
    try {
      return await run()
    } catch (error) {
      const unique = isUniqueViolation(error, columns)
      if (unique === false) throw error
      const fields = unique === undefined ? undefined : [{ path: unique, message: said("taken"), code: "unique" }]
      return fail(fields ? ServiceErrorKind.validation : ServiceErrorKind.conflict, said("taken"), {
        status: fields ? 422 : 409,
        reason: fields ? ErrorReason.validation : ErrorReason.conflict,
        ...(fields ? { fields } : {}),
      })
    }
  }

  async function total(where: SQL | undefined): Promise<number> {
    const [first] = rowsOf(await db.select({ value: orm.count() }).from(table).where(where))
    return Number(first?.value ?? 0)
  }

  async function embed(rows: Row[], include: readonly string[] | undefined): Promise<Row[]> {
    const wanted = (include ?? []).flatMap((name) => {
      const relation = options.include?.[name]
      return relation === undefined ? [] : [[name, relation] as const]
    })
    if (wanted.length === 0 || rows.length === 0) return rows
    const embedded = rows.map((row) => ({ ...row }))
    await Promise.all(wanted.map(([name, relation]) => embedOne(embedded, name, relation)))
    return embedded
  }

  async function embedOne(rows: Row[], name: string, relation: DrizzleInclude) {
    const other: Columns = orm.getTableColumns(relation.table)
    const references = relation.references ?? "id"
    const belongs = relation.kind === RelationKind.belongsTo
    const [here, there] = belongs ? [relation.foreignKey, references] : [references, relation.foreignKey]
    const target = other[there]
    if (target === undefined) fail(ServiceErrorKind.validation, said("notAFilter", { key: there }))
    const keys = [...new Set(rows.map((row) => row[here]).filter((value) => value !== null && value !== undefined))]
    const related =
      keys.length === 0 ? [] : rowsOf(await db.select().from(relation.table).where(orm.inArray(target, keys)))
    for (const row of rows) {
      const matches = related.filter((entry) => String(entry[there]) === String(row[here]))
      row[name] = belongs ? (matches[0] ?? null) : matches
    }
  }

  async function read(where: SQL | undefined): Promise<Row | undefined> {
    const [row] = rowsOf(await db.select().from(table).where(where).orderBy().limit(1))
    return row
  }

  const byId = (id: unknown, context: CallContext, deleted = false) =>
    orm.and(orm.eq(idColumn, columnValue(idColumn, id)), scope(context, deleted))

  async function current(id: unknown, context: CallContext): Promise<Row> {
    const row = await read(byId(id, context))
    if (row === undefined) fail(ServiceErrorKind.notFound, said("noRecord"), { status: 404 })
    return row
  }

  function demandVersion(row: Row, version: Version | undefined) {
    if (versionKey === undefined || version === undefined) return
    const now = versionOf(typed(row))
    if (now !== undefined && bareVersion(version) === String(now)) return
    fail(ServiceErrorKind.conflict, said("changed"), {
      status: 409,
      reason: ErrorReason.editConflict,
      current: row,
    })
  }

  function nextVersion(row: Row | undefined): unknown {
    if (versionColumn === undefined) return undefined
    const was = versionKey === undefined ? undefined : row?.[versionKey]
    if (versionColumn.dataType === DataType.number) return isNumber(was) ? was + 1 : 1
    if (versionColumn.dataType === DataType.string) return new Date().toISOString()
    return new Date()
  }

  function writable(input: unknown): Row {
    if (!isRecord(input)) return {}
    return Object.fromEntries(
      Object.entries(input).filter(
        ([key, value]) => columns[key] !== undefined && key !== versionKey && key !== softKey && value !== undefined,
      ),
    )
  }

  function demandTenant(values: Row, tenant: string | undefined) {
    if (tenantKey === undefined || tenant === undefined) return
    if (tenantKey in values && String(values[tenantKey]) !== tenant)
      fail(ServiceErrorKind.validation, said("keyChanged", { key: tenantKey }))
    values[tenantKey] = tenant
  }

  const softSet = (value: unknown): Row => (softKey === undefined ? {} : { [softKey]: value })

  function stamp(): unknown {
    if (softColumn === undefined) return undefined
    if (softColumn.dataType === DataType.boolean) return true
    if (softColumn.dataType === DataType.number) return Date.now()
    if (softColumn.dataType === DataType.string) return new Date().toISOString()
    return new Date()
  }

  function targetWhere(target: Target<Id, Filter>, context: CallContext, deleted: boolean): SQL | undefined {
    if (target.kind === TargetKind.ids) {
      const ids = target.ids.map((id) => columnValue(idColumn, id))
      return orm.and(orm.inArray(idColumn, ids), scope(context, deleted))
    }
    const except = target.except.map((id) => columnValue(idColumn, id))
    return orm.and(
      matching(target.filter, target.search),
      except.length === 0 ? undefined : orm.notInArray(idColumn, except),
      scope(context, deleted),
    )
  }

  async function listByCursor(
    query: Query<Filter>,
    where: SQL | undefined,
    sort: SortSpec[],
    size: number,
  ): Promise<Page<Row>> {
    if (isPagePosition(query.position)) return { items: [] }
    const { cursor, direction } = query.position
    const backward = direction === CursorDirection.backward
    const values = cursor === null ? undefined : decodeCursor(cursor, columns, sort)
    const after = values === undefined ? undefined : keysetCondition(orm, columns, sort, values, backward)
    const fetched = rowsOf(
      await db
        .select()
        .from(table)
        .where(orm.and(where, after))
        .orderBy(...orderOf(orm, columns, sort, backward))
        .limit(size + 1),
    )
    const more = fetched.length > size
    const page = fetched.slice(0, size)
    const items = backward ? page.toReversed() : page
    const first = items[0]
    const last = items.at(-1)
    const hasMore = backward ? values !== undefined : more
    const hasPrevious = backward ? more : values !== undefined
    return {
      items,
      total: await total(where),
      hasMore,
      hasPrevious,
      nextCursor: hasMore && last !== undefined ? encodeCursor(last, sort) : null,
      prevCursor: hasPrevious && first !== undefined ? encodeCursor(first, sort) : null,
    }
  }

  async function list(query: Query<Filter>, context: CallContext): Promise<Page<R>> {
    const sort = sortOf(query.sort)
    const size = Math.min(Math.max(1, Math.trunc(query.size)), maxPageSize)
    const where = orm.and(matching(query.filter, query.search), scope(context, isDeletedFilter(query.filter)))
    let page: Page<Row>
    if (isPagePosition(query.position)) {
      const number = Math.max(1, Math.trunc(query.position.page))
      const start = (number - 1) * size
      const items = rowsOf(
        await db
          .select()
          .from(table)
          .where(where)
          .orderBy(...orderOf(orm, columns, sort, false))
          .limit(size)
          .offset(start),
      )
      const count = await total(where)
      page = {
        items,
        total: count,
        hasMore: start + items.length < count,
        hasPrevious: number > 1,
      }
    } else page = await listByCursor(query, where, sort, size)
    return {
      ...page,
      items: (await embed(page.items, query.include)).map(typed),
    }
  }

  const service: DrizzleService<R, Id> = {
    capabilities: {
      position: options.position ?? PagePositionKind.page,
      total: TotalKind.exact,
      maxPageSize,
      bulkByQuery: true,
      ...(versionKey === undefined ? {} : { versioned: true }),
      ...(softKey === undefined ? {} : { restore: true }),
    },
    list,
    async count(filter, context) {
      return total(orm.and(matching(filter, context.search), scope(context, isDeletedFilter(filter))))
    },
    async get(id, context) {
      return typed(await current(id, context))
    },
    async getMany(ids, context) {
      if (ids.length === 0) return []
      const where = orm.and(
        orm.inArray(
          idColumn,
          ids.map((id) => columnValue(idColumn, id)),
        ),
        scope(context),
      )
      return rowsOf(await db.select().from(table).where(where)).map(typed)
    },
    async create(input, context) {
      const values = writable(input)
      demandTenant(values, tenantIn(context))
      if (versionKey !== undefined) values[versionKey] = nextVersion(undefined)
      const created = await guard(async () => {
        const insert = db.insert(table).values(values)
        if (insert.returning) return rowsOf(await insert.returning())[0]
        if (insert.$returningId) {
          const [ids] = rowsOf(await insert.$returningId())
          return read(byId(ids?.[idKey] ?? values[idKey], context))
        }
        await insert
        return read(byId(values[idKey], context))
      })
      if (created === undefined) fail(ServiceErrorKind.notFound, said("noRecord"), { status: 404 })
      return typed(created)
    },
    async update(id, patch, context) {
      const before = await current(id, context)
      demandVersion(before, context.version)
      const values = writable(patch)
      if (idKey in values && String(values[idKey]) !== String(before[idKey]))
        fail(ServiceErrorKind.validation, said("idChanged"))
      delete values[idKey]
      demandTenant(values, tenantIn(context))
      const was = versionKey === undefined ? undefined : before[versionKey]
      if (versionKey !== undefined) values[versionKey] = nextVersion(before)
      const where = orm.and(
        byId(id, context),
        // Spec: the version guards the write itself, so a save that lands between the read and here still conflicts.
        versionColumn === undefined || was === undefined || was === null ? undefined : orm.eq(versionColumn, was),
      )
      const updated = await guard(async () => {
        const write = db.update(table).set(values).where(where)
        if (write.returning) return rowsOf(await write.returning())[0]
        await write
        return read(byId(id, context))
      })
      if (updated === undefined) {
        const now = await current(id, context)
        fail(ServiceErrorKind.conflict, said("changed"), {
          status: 409,
          reason: ErrorReason.editConflict,
          current: now,
        })
      }
      return typed(updated)
    },
    async remove(target, context) {
      if (target.kind === TargetKind.ids && target.ids.length === 1 && context.version !== undefined)
        demandVersion(await current(target.ids[0], context), context.version)
      const where = targetWhere(target, context, false)
      if (softColumn !== undefined) {
        await db.update(table).set(softSet(stamp())).where(where)
        return
      }
      await db.delete(table).where(where)
    },
    async restore(target, context) {
      if (softColumn === undefined) fail(ServiceErrorKind.validation, said("notAllowed"))
      await db
        .update(table)
        .set(softSet(softColumn.dataType === DataType.boolean ? false : null))
        .where(targetWhere(target, context, true))
    },
    versionOf,
  }
  return service
}
