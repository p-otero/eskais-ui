import type {
  includeOf as includeOfRelations,
  RelationContext,
  relationsRead as relationsReadBy,
  Relations,
  resolveRelations as resolveAll,
  withoutStaleRelations as withoutStale,
} from "./relations.ts"
import type { columnThrough as through, pathsAdded as added } from "../field/field-through.ts"
import type { withChildRules as childRules } from "../field/field-child-rules.ts"
import type { inlineRows as rowsInline } from "./inline-row-fields.ts"

/** What a resource with relations runs: installed by each field and `hasMany` that names or holds other records. */
export type RelationSupport = {
  includeOf: typeof includeOfRelations
  relationsRead: typeof relationsReadBy
  resolveRelations: typeof resolveAll
  withoutStaleRelations: typeof withoutStale
  columnThrough: typeof through
  pathsAdded: typeof added
  withChildRules: typeof childRules
  inlineRows: typeof rowsInline
}

// Perf: a resource without relations never loads their code; declaring one installs it.
let installed: RelationSupport | undefined

export function installRelations(support: RelationSupport) {
  installed ??= support
}

function supportFor(relations: Relations): RelationSupport | undefined {
  if (installed !== undefined || Object.keys(relations).length === 0) return installed
  throw new Error("Declare a resource's relations with its fields (relation, lines, group) and hasMany.")
}

export const includeOf = (relations: Relations, paths: readonly string[]): string[] =>
  supportFor(relations)?.includeOf(relations, paths) ?? []

export const relationsRead = (relations: Relations, paths: readonly string[]): string[] =>
  supportFor(relations)?.relationsRead(relations, paths) ?? []

export const resolveRelations = <T>(
  resource: { readonly relations: Relations },
  rows: readonly T[],
  paths: readonly string[],
  context: RelationContext,
): Promise<T[]> =>
  supportFor(resource.relations)?.resolveRelations(resource, rows, paths, context) ?? Promise.resolve([...rows])

export const withoutStaleRelations = <T>(relations: Relations, before: unknown, after: T): T =>
  supportFor(relations)?.withoutStaleRelations(relations, before, after) ?? after

/** The column a path reaches through a relation or a group (`customer.email`); nothing for one that reaches none. */
export const columnThrough = <T>(...args: Parameters<typeof through<T>>): ReturnType<typeof through<T>> =>
  installed?.columnThrough<T>(...args)

/** The columns a relation adds to the list with its `columns`, by their path in the row. */
export const pathsAdded = (...args: Parameters<typeof added>): string[] => installed?.pathsAdded(...args) ?? []

/** A line's or a group's fields with the rules their parent says of them; only those declare children. */
export const withChildRules: typeof childRules = (children, said) =>
  installed === undefined ? [...children] : installed.withChildRules(children, said)

export const inlineRowsOf = <T>(...args: Parameters<typeof rowsInline<T>>): ReturnType<typeof rowsInline<T>> =>
  installed?.inlineRows<T>(...args) ?? []
