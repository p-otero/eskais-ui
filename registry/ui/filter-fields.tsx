"use client"

import { useState, type FocusEvent, type MouseEvent } from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import {
  appliesAtOnce,
  FilterField,
  type FilterDistribution,
  type FilterFieldLabels,
} from "@/components/ui/filter-field"
import { useFilterScope } from "@/components/ui/filter-scope"
import { FilterSearch } from "@/components/ui/filter-search"
import {
  type FilterField as FilterFieldDefinition,
  FilterFieldKind,
  type FilterSchema,
  type FilterValues,
  isActiveValue,
  searchFieldOf,
} from "@/lib/filter-schema"
import { assumeType } from "@/lib/narrow"
import type { PageController } from "@/lib/page-controller"
import { cn } from "@/lib/utils"

type FilterFieldsProps<S extends FilterSchema> = {
  /** The fields shown, in order. Default: every field, the search field first. */
  fields?: readonly (keyof S & string)[]
  /** The fields' words, and the text and name of the button that clears them. */
  labels?: Partial<FilterFieldLabels> & { reset?: string }
  valueLabels?: Readonly<Record<string, string>>
  /** Writes the fields' dates and numbers; the page's `<html lang>` by default (`useLocale`). */
  locale?: string
  /** Number fields to show as a range over a histogram, by key: `{ price: { buckets } }`, counted with the other filters. */
  distributions?: Readonly<Partial<Record<keyof S & string, FilterDistribution>>>
  schema?: S
  controller?: PageController<FilterValues<S>>
  /** A button after the fields that clears them, shown while one of them is set. Default true. */
  reset?: boolean
  /** Each field's wrapper. */
  className?: string
}

type Typed = { key: string; from: string; value: unknown }

const fieldClassName = "min-w-0 sm:max-w-64 sm:flex-1"

const focusable = "input, button, [tabindex]:not([tabindex='-1'])"

/**
 * Every filter as a labelled control, always visible, inside a `FilterScope`: a choice applies as it changes, a typed
 * text or number when Enter is pressed or focus leaves it, and the search after the controller's debounce. While one
 * of them is set, a reset button after them clears the fields it shows.
 */
function FilterFields<S extends FilterSchema>({
  fields,
  labels,
  valueLabels,
  locale,
  distributions,
  reset = true,
  className,
  ...props
}: FilterFieldsProps<S>) {
  const { schema, controller, state } = useFilterScope(props)
  const [typed, setTyped] = useState<Typed | null>(null)
  const searchKey = searchFieldOf(schema)
  const keys = fields ?? [
    ...(searchKey === undefined ? [] : [searchKey]),
    ...Object.keys(schema).filter((key) => key !== searchKey),
  ]
  const values = state.filter as Record<string, unknown>
  const apply = (key: string, value: unknown) => {
    // Workaround: TypeScript can't relate a field's value to the mapped filter type through a string key.
    controller.setFilterValue(key, assumeType<FilterValues<S>[keyof S & string]>(value))
  }
  const commit = () => {
    if (!typed) return
    setTyped(null)
    if (JSON.stringify(typed.value) !== typed.from) apply(typed.key, typed.value)
  }
  const leave = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) commit()
  }
  const searching = searchKey !== undefined && keys.includes(searchKey) && state.searchText !== ""
  const filtered = searching || keys.some((key) => isActiveValue(values[key]))
  const clear = (event: MouseEvent<HTMLElement>) => {
    const button = event.currentTarget
    setTyped(null)
    if (searching) controller.setSearch("", { immediate: true })
    controller.setFilter((previous) => {
      const next = { ...previous }
      for (const key of keys) delete next[key]
      return next
    })
    // Spec: the button goes away with the filters, so focus moves to the first field rather than to the page.
    if (button.ownerDocument.activeElement === button)
      [...(button.parentElement?.querySelectorAll<HTMLElement>(focusable) ?? [])]
        .find((element) => element !== button)
        ?.focus()
  }
  const controls = keys.map((key) => {
    const field: FilterFieldDefinition | undefined = schema[key]
    if (!field) return null
    if (key === searchKey)
      return (
        <Field key={key} className={cn(fieldClassName, className)}>
          <FieldLabel>{field.label}</FieldLabel>
          <FilterSearch className="sm:max-w-none" />
        </Field>
      )
    const applied = values[key]
    const distribution: FilterDistribution | undefined = distributions?.[key]
    if (appliesAtOnce(field, distribution))
      return (
        <FilterField
          key={key}
          field={field}
          value={applied}
          labels={labels}
          valueLabels={valueLabels}
          locale={locale}
          distribution={distribution}
          onValueChange={(value) => {
            apply(key, value)
          }}
          className={cn(
            field.kind === FilterFieldKind.boolean && field.checkbox === true ? "min-h-field-control" : fieldClassName,
            className,
          )}
        />
      )
    const from = JSON.stringify(applied)
    const draft = typed?.key === key && typed.from === from ? typed : undefined
    return (
      <div key={key} data-slot="filter-fields-typed" onBlur={leave} className={cn(fieldClassName, className)}>
        <FilterField
          field={field}
          value={draft ? draft.value : applied}
          labels={labels}
          locale={locale}
          onValueChange={(value) => {
            setTyped({ key, from, value })
          }}
          onSubmit={commit}
        />
      </div>
    )
  })
  return (
    <>
      {controls}
      {reset && filtered && (
        <Button variant="ghost" render={(part) => <button {...part} data-slot="filter-fields-reset" />} onClick={clear}>
          {labels?.reset ?? "Reset filters"}
        </Button>
      )}
    </>
  )
}

export { FilterFields }
export type { FilterFieldsProps }
