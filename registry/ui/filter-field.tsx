"use client"

import { useId, useState, type ReactNode } from "react"

import { Checkbox, CheckboxGroup, CheckboxIndicator } from "@/components/ui/checkbox"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select } from "@/components/ui/select"
import { filterFieldLabels, type FilterFieldLabels } from "@/components/ui/filter-field-labels"
import { LazyRetry } from "@/components/ui/lazy-retry"
import { RangeHistogramShell } from "@/components/ui/range-histogram-layout"
import { lazyModule, LazyStatus, LoadStart, useLazyModules, type LazyModule } from "@/components/ui/use-lazy-module"
import { appliesAtOnce } from "@/components/ui/filter-rules"
import { type FilterField as FilterFieldDefinition, FilterFieldKind, type FilterSchema } from "@/lib/filter-schema"
import type { HistogramBucket } from "@/lib/histogram-buckets"
import { useLocale } from "@/lib/locale"
import { isStringArray } from "@/lib/narrow"
import { cn } from "@/lib/utils"

const legendClassName = "text-body-sm font-medium"

/** How a number field's values spread, with the other filters applied: it turns the field into a range histogram. */
type FilterDistribution = {
  buckets: readonly HistogramBucket[]
  /** New buckets are on their way, as when another filter changed. */
  loading?: boolean
}

type FilterFieldProps = {
  field: FilterFieldDefinition
  value: unknown
  onValueChange: (value: unknown) => void
  labels?: Partial<FilterFieldLabels>
  /** Labels of remote option values that haven't loaded, like ids from the URL. */
  valueLabels?: Readonly<Record<string, string>>
  /** Enter in a text or number input, to apply at once. */
  onSubmit?: () => void
  /** The labels of remote options as they are chosen, for a summary that shows labels, not ids. */
  onValueLabels?: (labels: Readonly<Record<string, string>>) => void
  /** Writes dates and numbers in the pickers and inputs; the page's `<html lang>` by default (`useLocale`). */
  locale?: string
  /** For a number field, shows it as two thumbs over a histogram of these buckets, with a range for its value. */
  distribution?: FilterDistribution
  className?: string
}

/** What each kind of filter's control takes: a `FilterField`'s props, its labels complete. */
type FilterControlProps = Omit<FilterFieldProps, "labels"> & { labels: FilterFieldLabels }

function TextControl({ field, value, onValueChange, onSubmit, className }: FilterControlProps) {
  return (
    <Field className={className}>
      <FieldLabel>{field.label}</FieldLabel>
      <Input
        value={typeof value === "string" ? value : ""}
        placeholder={field.kind === FilterFieldKind.text ? field.placeholder : undefined}
        onValueChange={(next) => {
          onValueChange(next === "" ? undefined : next)
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") onSubmit?.()
        }}
      />
    </Field>
  )
}

function OptionsLabel({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span id={id} className={legendClassName}>
      {children}
    </span>
  )
}

function OptionsControl({ field, value, onValueChange, labels, className }: FilterControlProps) {
  const labelId = useId()
  if (field.kind !== FilterFieldKind.options) return null
  if (!field.multiple) {
    return (
      <Field className={className}>
        <FieldLabel>{field.label}</FieldLabel>
        <Select
          options={field.options}
          value={typeof value === "string" ? value : null}
          onValueChange={(next) => {
            onValueChange(next ?? undefined)
          }}
          placeholder={field.allLabel ?? labels.any}
          emptyOption={field.allLabel ?? labels.any}
        />
      </Field>
    )
  }
  const checked = isStringArray(value) ? value : []
  return (
    <div data-slot="filter-field" className={cn("flex flex-col gap-items", className)}>
      <OptionsLabel id={labelId}>{field.label}</OptionsLabel>
      <CheckboxGroup
        aria-labelledby={labelId}
        value={checked}
        onValueChange={(next) => {
          onValueChange(next.length === 0 ? undefined : next)
        }}
        className="flex flex-col gap-items"
      >
        {field.options.map((option) => (
          <Label
            key={option.value}
            className="flex items-center gap-items pointer-coarse:min-h-(--control-height-touch)"
          >
            <Checkbox value={option.value}>
              <CheckboxIndicator />
            </Checkbox>
            {option.label}
          </Label>
        ))}
      </CheckboxGroup>
    </div>
  )
}

function BooleanControl({ field, value, onValueChange, labels, className }: FilterControlProps) {
  if (field.kind !== FilterFieldKind.boolean) return null
  if (field.checkbox === true)
    return (
      <Label className={cn("flex items-center gap-items pointer-coarse:min-h-(--control-height-touch)", className)}>
        <Checkbox
          checked={value === true}
          onCheckedChange={(checked) => {
            onValueChange(checked === true ? true : undefined)
          }}
        >
          <CheckboxIndicator />
        </Checkbox>
        {field.label}
      </Label>
    )
  const options = [
    { value: "true", label: field.trueLabel ?? labels.yes },
    { value: "false", label: field.falseLabel ?? labels.no },
  ]
  return (
    <Field className={className}>
      <FieldLabel>{field.label}</FieldLabel>
      <Select
        options={options}
        value={typeof value === "boolean" ? String(value) : null}
        onValueChange={(next) => {
          onValueChange(next === null ? undefined : next === "true")
        }}
        placeholder={field.allLabel ?? labels.any}
        emptyOption={field.allLabel ?? labels.any}
      />
    </Field>
  )
}

type FilterControlModule = { default: (props: FilterControlProps) => ReactNode }

// Perf: a list loads only the controls its filters take; these three bring a calendar, a number field and a search.
const loadedByKind = {
  number: lazyModule<FilterControlModule>(() => import("@/components/ui/filter-field-number"), {
    start: LoadStart.used,
  }),
  date: lazyModule<FilterControlModule>(() => import("@/components/ui/filter-field-date"), { start: LoadStart.used }),
  remoteOption: lazyModule<FilterControlModule>(() => import("@/components/ui/filter-field-remote"), {
    start: LoadStart.used,
  }),
  range: lazyModule<FilterControlModule>(() => import("@/components/ui/filter-field-range-control"), {
    start: LoadStart.used,
  }),
}

function lazyControlOf({ kind, control }: FilterFieldDefinition, distribution?: FilterDistribution) {
  if (control !== undefined) return undefined
  if (kind === FilterFieldKind.number && distribution !== undefined) return loadedByKind.range
  if (kind === FilterFieldKind.dateRange) return loadedByKind.date
  return kind === FilterFieldKind.number || kind === FilterFieldKind.date || kind === FilterFieldKind.remoteOption
    ? loadedByKind[kind]
    : undefined
}

// Spec: the control's place while its module loads, so nothing below it moves.
function PendingControl({ field, className }: FilterControlProps) {
  return (
    <Field className={className} aria-busy="true">
      <FieldLabel>{field.label}</FieldLabel>
      <span className="h-field-control w-full rounded-control border border-input" />
    </Field>
  )
}

// Spec: a range's frame is as tall as the range, so the fields below it stay where they are.
function PendingRange({ field, labels, className }: FilterControlProps) {
  return <RangeHistogramShell label={field.label} minLabel={labels.min} maxLabel={labels.max} className={className} />
}

function LoadedControl({ module, props }: { module: LazyModule<FilterControlModule>; props: FilterControlProps }) {
  const [modules] = useState([module])
  const status = useLazyModules(modules)
  if (status === LazyStatus.failed)
    return (
      <div className={props.className}>
        <LazyRetry modules={modules} labels={props.labels} />
      </div>
    )
  const Control = status === LazyStatus.ready ? module.loaded()?.default : undefined
  if (Control !== undefined) return <Control {...props} />
  return props.distribution === undefined ? <PendingControl {...props} /> : <PendingRange {...props} />
}

function OwnControl({ field, value, onValueChange, className }: FilterControlProps) {
  const { control: Control } = field
  if (Control === undefined) return null
  return (
    <Field className={className}>
      <FieldLabel>{field.label}</FieldLabel>
      <Control value={value} onChange={onValueChange} />
    </Field>
  )
}

function FilterField({ locale: localeProp, ...rest }: FilterFieldProps) {
  const locale = useLocale(localeProp)
  const props = { ...rest, locale, labels: { ...filterFieldLabels, ...rest.labels } }
  const lazy = lazyControlOf(props.field, props.distribution)
  if (props.field.control !== undefined) return <OwnControl {...props} />
  if (lazy !== undefined)
    return <LoadedControl key={lazy === loadedByKind.range ? "range" : props.field.kind} module={lazy} props={props} />
  switch (props.field.kind) {
    case FilterFieldKind.options:
      return <OptionsControl {...props} />
    case FilterFieldKind.boolean:
      return <BooleanControl {...props} />
    default:
      return <TextControl {...props} />
  }
}

/** Starts loading the controls `schema`'s filters take, for a screen that opens them later. */
function loadFilterControls(
  schema: FilterSchema,
  distributions?: Readonly<Partial<Record<string, FilterDistribution>>>,
) {
  for (const [key, field] of Object.entries(schema)) {
    // Spec: a load that failed is asked for again, and reported, by the control that needs it.
    lazyControlOf(field, distributions?.[key])
      ?.load()
      .catch(() => {})
  }
}

export { appliesAtOnce, FilterField, filterFieldLabels, loadFilterControls }
export type { FilterControlProps, FilterDistribution, FilterFieldLabels, FilterFieldProps }
