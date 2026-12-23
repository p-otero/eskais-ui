"use client"

import { filterFieldLabels } from "@/components/ui/filter-field-labels"
import type { FilterFieldsProps } from "@/components/ui/filter-fields"
import type { FilterPanelProps } from "@/components/ui/filter-panel"
import { useFilterScope } from "@/components/ui/filter-scope"
import { LazyRetry } from "@/components/ui/lazy-retry"
import { RangeHistogramShell } from "@/components/ui/range-histogram-layout"
import {
  LazyStatus,
  LoadStart,
  lazyModule,
  useDeclaredModule,
  useLazyModules,
  useModuleOnceLoaded,
  type LazyModule,
} from "@/components/ui/use-lazy-module"
import { useLoadWhenIdle } from "@/components/ui/use-filter-controls"
import { FilterFieldKind, searchFieldOf, type FilterField, type FilterSchema } from "@/lib/filter-schema"
import { cn } from "@/lib/utils"

/** `FilterFields`, which loads for a list that shows every filter in a row. */
const fieldsPart = lazyModule(() => import("@/components/ui/filter-fields"), { start: LoadStart.used })
const panelPart = lazyModule(() => import("@/components/ui/filter-panel"), { start: LoadStart.used })
const fieldsParts = [fieldsPart]
const panelParts = [panelPart]
const noParts: readonly LazyModule<unknown>[] = []

const loadPanel = () => {
  panelPart.load().catch(() => {})
}

function FieldsPlace<S extends FilterSchema>({
  fields,
  distributions,
  labels,
  className,
  ...props
}: FilterFieldsProps<S>) {
  const { schema } = useFilterScope(props)
  const words = { ...filterFieldLabels, ...labels }
  const searchKey = searchFieldOf(schema)
  const keys = fields ?? Object.keys(schema).toSorted((a, b) => Number(b === searchKey) - Number(a === searchKey))
  return keys.map((key) => {
    const field: FilterField | undefined = schema[key]
    if (field === undefined) return null
    if (field.kind === FilterFieldKind.number && distributions?.[key] !== undefined)
      return (
        <RangeHistogramShell
          key={key}
          label={field.label}
          minLabel={words.min}
          maxLabel={words.max}
          className={cn("min-w-0 sm:max-w-64 sm:flex-1", className)}
        />
      )
    const isCheckbox = field.kind === FilterFieldKind.boolean && field.checkbox === true
    const choices = field.kind === FilterFieldKind.options && field.multiple === true ? field.options : undefined
    return (
      <div
        key={key}
        aria-hidden="true"
        data-slot="filter-field-place"
        className={cn(
          "flex flex-col gap-inline",
          isCheckbox ? "min-h-field-control" : "min-w-0 sm:max-w-64 sm:flex-1",
          className,
        )}
      >
        <span className="text-sm font-medium">{field.label}</span>
        {choices?.map((choice) => (
          <span key={choice.value} className="invisible text-sm pointer-coarse:min-h-(--control-height-touch)">
            {choice.label}
          </span>
        ))}
        {isCheckbox || choices ? null : <span className="h-field-control w-full rounded-control border border-input" />}
      </div>
    )
  })
}

/** `FilterFields` for a list that may not show them: their place until they're here, and a retry if they fail. */
function LazyFilterFields<S extends FilterSchema>(props: FilterFieldsProps<S>) {
  const { status, part } = useDeclaredModule(fieldsPart)
  if (status === LazyStatus.failed)
    return <LazyRetry modules={fieldsParts} labels={{ ...filterFieldLabels, ...props.labels }} />
  if (part === undefined) return <FieldsPlace {...props} />
  return <part.FilterFields {...props} />
}

/** `FilterPanel`, which loads once the page is idle or when it opens. */
function LazyFilterPanel<S extends FilterSchema>(props: FilterPanelProps<S>) {
  const status = useLazyModules(props.open ? panelParts : noParts)
  const loaded = useModuleOnceLoaded(panelPart)
  useLoadWhenIdle(loadPanel)
  if (status === LazyStatus.failed)
    return <LazyRetry modules={panelParts} labels={{ ...filterFieldLabels, ...props.labels?.field }} />
  const part = props.open && status === LazyStatus.ready ? panelPart.loaded() : loaded
  return part === undefined ? null : <part.FilterPanel {...props} />
}

export { fieldsPart, LazyFilterFields, LazyFilterPanel }
