import {
  activeFilterKeys,
  type FilterField,
  FilterFieldKind,
  type FilterSchema,
  type FilterValues,
  searchFieldOf,
} from "@/lib/filter-schema"

/** `false` for typed fields (text, number), which apply on Enter or close; a number over a distribution applies its range. */
function appliesAtOnce(field: FilterField, distribution?: unknown) {
  return field.kind !== FilterFieldKind.text && (field.kind !== FilterFieldKind.number || distribution !== undefined)
}

/** Up to this many fields each have an add button of their own; past it, they share an "Add filter" menu. */
const maxAddButtons = 3

/** Leaves out the search field, as `FilterPanelTrigger count` expects. */
function countActiveFilters<S extends FilterSchema>(schema: S, values: FilterValues<S>) {
  const searchKey = searchFieldOf(schema)
  return activeFilterKeys(schema, values).filter((key) => key !== searchKey).length
}

export { appliesAtOnce, countActiveFilters, maxAddButtons }
