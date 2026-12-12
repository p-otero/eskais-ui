import type * as DrizzleOrm from "drizzle-orm"
import type { SQL, Table } from "drizzle-orm"

import type { RelationKind } from "../core/constants.ts"
import type { PagePositionKind } from "../core/constants.ts"
import type { Session } from "../session/session.ts"

/**
 * What the adapter builds SQL with: pass `import * as orm from "drizzle-orm"`. The entry imports drizzle-orm's types
 * only, so an app without Drizzle never loads it.
 */
export type DrizzleOperators = {
  readonly and: typeof DrizzleOrm.and
  readonly or: typeof DrizzleOrm.or
  readonly not: typeof DrizzleOrm.not
  readonly eq: typeof DrizzleOrm.eq
  readonly ne: typeof DrizzleOrm.ne
  readonly gt: typeof DrizzleOrm.gt
  readonly gte: typeof DrizzleOrm.gte
  readonly lt: typeof DrizzleOrm.lt
  readonly lte: typeof DrizzleOrm.lte
  readonly inArray: typeof DrizzleOrm.inArray
  readonly notInArray: typeof DrizzleOrm.notInArray
  readonly isNull: typeof DrizzleOrm.isNull
  readonly asc: typeof DrizzleOrm.asc
  readonly desc: typeof DrizzleOrm.desc
  readonly sql: typeof DrizzleOrm.sql
  readonly count: typeof DrizzleOrm.count
  readonly getTableColumns: typeof DrizzleOrm.getTableColumns
}

type Rows = PromiseLike<unknown[]>

export interface DrizzleLimited extends Rows {
  offset(offset: number): Rows
}

export interface DrizzleOrdered extends Rows {
  limit(limit: number): DrizzleLimited
}

export interface DrizzleFiltered extends Rows {
  orderBy(...columns: SQL[]): DrizzleOrdered
}

export interface DrizzleSelect extends Rows {
  where(condition: SQL | undefined): DrizzleFiltered
}

export interface DrizzleInsert extends PromiseLike<unknown> {
  /** SQLite and PostgreSQL. */
  returning?: () => Rows
  /** MySQL. */
  $returningId?: () => Rows
}

export interface DrizzleUpdate extends PromiseLike<unknown> {
  returning?: () => Rows
}

/** The part of a Drizzle database the adapter calls: `drizzle(…)` of any dialect fits it. */
export interface DrizzleDatabase {
  select(fields?: Record<string, SQL>): { from(table: Table): DrizzleSelect }
  insert(table: Table): {
    values(values: Record<string, unknown>): DrizzleInsert
  }
  update(table: Table): {
    set(values: Record<string, unknown>): {
      where(condition: SQL | undefined): DrizzleUpdate
    }
  }
  delete(table: Table): {
    where(condition: SQL | undefined): PromiseLike<unknown>
  }
}

/**
 * A relation `include` embeds under its name. `belongsTo`: this table's `foreignKey` holds the other's `references`
 * (`id` by default). `hasMany`: the other table's `foreignKey` holds this table's `references`.
 */
export type DrizzleInclude = {
  kind: typeof RelationKind.belongsTo | typeof RelationKind.hasMany
  table: Table
  foreignKey: string
  references?: string | undefined
}

export type DrizzleTenantScope = {
  /** The column, by its key in the table, that holds each row's tenant. */
  column: string
  /** The tenant a call is for. Default the session's (`tenant`, else `organization`). */
  of?: ((session: Session | undefined) => string | undefined) | undefined
}

export type DrizzleResourceOptions<Row> = {
  db: DrizzleDatabase
  orm: DrizzleOperators
  /** The id column's key. Default `id`. */
  id?: (keyof Row & string) | undefined
  /** The columns a search matches, every word in one of them, ignoring case. Default every text column. */
  search?: readonly (keyof Row & string)[] | undefined
  /**
   * A column that changes on every update: an integer goes up by one, a date or text column takes the time. It is the
   * `ETag`, and an update or delete from an older version fails as an edit conflict.
   */
  version?: (keyof Row & string) | undefined
  /** A date, number, text or boolean column marking a removed row, which `restore` brings back. */
  softDelete?: (keyof Row & string) | undefined
  /** Every read is filtered by the call's tenant, every create writes it and no update moves it. */
  tenant?: DrizzleTenantScope | undefined
  /** Relations a list or a read embeds when the query names them in `include`. */
  include?: Readonly<Record<string, DrizzleInclude>> | undefined
  /** Default `PagePositionKind.page`; lists take a page or a cursor either way. */
  position?: PagePositionKind | undefined
  /** Default 100. */
  maxPageSize?: number | undefined
}
