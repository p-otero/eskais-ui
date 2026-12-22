"use client"

import { PlusIcon } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import type { FilterChipsProps } from "@/components/ui/filter-chips"
import { filterFieldLabels } from "@/components/ui/filter-field-labels"
import { maxAddButtons } from "@/components/ui/filter-rules"
import { useFilterScope } from "@/components/ui/filter-scope"
import { LazyRetry } from "@/components/ui/lazy-retry"
import { LazyStatus, LoadStart, lazyModule, useDeclaredModule } from "@/components/ui/use-lazy-module"
import {
  activeFilterKeys,
  FilterFieldKind,
  searchFieldOf,
  type FilterField,
  type FilterSchema,
} from "@/lib/filter-schema"
import { stringOf } from "@/lib/narrow"
import { cn } from "@/lib/utils"

/** `FilterChips`, which loads for a list that shows its filters as chips. */
const chipsPart = lazyModule(() => import("@/components/ui/filter-chips"), { start: LoadStart.used })
const chipsParts = [chipsPart]

// Spec: as wide as the chips and buttons that come, so the row wraps now where it will then. The chips' own module words
// a number, a date or a related record, so their place takes the raw value.
function valueText(field: FilterField | undefined, value: unknown) {
  const values: readonly unknown[] = Array.isArray(value) ? value : [value]
  const choices = field?.kind === FilterFieldKind.options ? field.options : []
  return values
    .map(stringOf)
    .map((item) => choices.find((choice) => choice.value === item)?.label ?? item)
    .join(", ")
}

function ChipsPlace<S extends FilterSchema>({ fields, labels, className, ...props }: FilterChipsProps<S>) {
  const { schema, state } = useFilterScope(props)
  const searchKey = searchFieldOf(schema)
  const offered = fields ?? Object.keys(schema).filter((key) => key !== searchKey)
  const active = activeFilterKeys(schema, state.filter).filter((key) => offered.includes(key))
  const available = offered.filter((key) => !active.includes(key))
  const nameOf = (key: string) => schema[key]?.label ?? key
  const add = labels?.addFilter ?? "Add filter"
  const adds = offered.length <= maxAddButtons ? available.map(nameOf) : available.length > 0 ? [add] : []
  return (
    <div
      aria-hidden="true"
      data-slot="filter-chips-place"
      className={cn("invisible flex w-full flex-wrap items-center gap-items", className)}
    >
      {active.map((key) => (
        <span key={key} className="inline-flex items-center">
          <span className={cn(buttonVariants({ variant: "outline" }), "max-w-64")}>
            <span className="truncate">{`${nameOf(key)}: ${valueText(schema[key], state.filter[key])}`}</span>
          </span>
          <span className="size-control" />
        </span>
      ))}
      {adds.map((name) => (
        <span key={name} className={buttonVariants({ variant: "ghost" })}>
          <PlusIcon />
          {name}
        </span>
      ))}
      {active.length > 0 ? (
        <span className={buttonVariants({ variant: "ghost" })}>{labels?.reset ?? "Reset filters"}</span>
      ) : null}
    </div>
  )
}

/** `FilterChips` for a list that may not show them: their place until they're here, and a retry if they fail. */
function LazyFilterChips<S extends FilterSchema>(props: FilterChipsProps<S>) {
  const { status, part } = useDeclaredModule(chipsPart)
  if (status === LazyStatus.failed)
    return <LazyRetry modules={chipsParts} labels={{ ...filterFieldLabels, ...props.labels?.field }} />
  if (part === undefined) return <ChipsPlace {...props} />
  return <part.FilterChips {...props} />
}

export { chipsPart, LazyFilterChips }
