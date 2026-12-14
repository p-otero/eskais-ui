"use client"

import { MenuTrigger } from "@ui-sdk/react/menu"
import { PopoverTrigger } from "@ui-sdk/react/popover"
import { useRef, useState } from "react"
import { PlusIcon, XIcon } from "lucide-react"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { FilterBar, FilterBarButton } from "@/components/ui/filter-bar"
import { appliesAtOnce, FilterField, type FilterFieldLabels } from "@/components/ui/filter-field"
import { useFilterScope } from "@/components/ui/filter-scope"
import { Popover, PopoverContent } from "@/components/ui/popover"
import {
  activeFilterKeys,
  isActiveValue,
  isDateInput,
  isNumberFilter,
  searchFieldOf,
  type DateInput,
  type FilterField as FilterFieldDefinition,
  type FilterSchema,
  type FilterValues,
} from "@/lib/filter-schema"
import { useLocale } from "@/lib/locale"
import { assumeType, isRecord } from "@/lib/narrow"
import type { PageController } from "@/lib/page-controller"
import { formatCount } from "@/lib/page-source"

type FilterChipsLabels = {
  /** Names the toolbar. */
  toolbar: string
  addFilter: string
  reset: string
  remove: (field: string) => string
  /** A chip's text, which is also its name: "Status: Open, Blocked". */
  chip: (field: string, summary: string) => string
  /** A multiple choice with more than two picks: "3 selected", the count in `locale`. */
  selected: (count: number, locale?: string) => string
  yes: string
  no: string
  field?: Partial<FilterFieldLabels>
}

const filterChipsLabels: FilterChipsLabels = {
  toolbar: "Filters",
  addFilter: "Add filter",
  reset: "Reset filters",
  remove: (field) => `Remove ${field} filter`,
  chip: (field, summary) => (summary === "" ? field : `${field}: ${summary}`),
  selected: (count, locale) => `${formatCount(count, locale)} selected`,
  yes: "Yes",
  no: "No",
}

const maxAddButtons = 3

const menuKey = "$menu"

const symbols = { eq: "=", neq: "≠", lt: "<", lte: "≤", gt: ">", gte: "≥" }

const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/

function calendarDayInAnyTimeZone(day: RegExpExecArray, locale: string | undefined) {
  const time = Date.UTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(time)
}

function dateText(value: DateInput | undefined, locale: string | undefined) {
  if (value === undefined) return ""
  if (typeof value === "string") {
    const day = dateOnly.exec(value)
    if (day) return calendarDayInAnyTimeZone(day, locale)
    const time = Date.parse(value)
    if (Number.isNaN(time)) return value
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(time)
  }
  if (value instanceof Date) return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(value)
  const temporalToLocaleString: unknown = Reflect.get(value, "toLocaleString")
  return typeof temporalToLocaleString === "function"
    ? String(Reflect.apply(temporalToLocaleString, value, [locale, { dateStyle: "medium" }]))
    : value.toString()
}

/** "Open, Blocked", "≥ 10", "Jan 1, 2026 – Jan 31, 2026", with numbers and dates in `locale`. */
function summarizeFilter(
  field: FilterFieldDefinition,
  value: unknown,
  labels: Pick<FilterChipsLabels, "selected" | "yes" | "no">,
  valueLabels?: Readonly<Record<string, string>>,
  locale?: string,
): string {
  if (!isActiveValue(value)) return ""
  switch (field.kind) {
    case "options":
    case "remoteOption": {
      const values = Array.isArray(value) ? value.map(String) : [String(value)]
      const name = (item: string) =>
        field.kind === "options"
          ? (field.options.find((option) => option.value === item)?.label ?? item)
          : (valueLabels?.[item] ?? item)
      return values.length > 2 ? labels.selected(values.length, locale) : values.map(name).join(", ")
    }
    case "boolean":
      if (field.checkbox === true && value === true) return ""
      return value === true ? (field.trueLabel ?? labels.yes) : (field.falseLabel ?? labels.no)
    case "number": {
      if (!isNumberFilter(value)) return String(value)
      const text = (number: number) => field.unit?.text(number) ?? formatCount(number, locale)
      if (value.op === "between") return `${text(value.min)}–${text(value.max)}`
      return `${symbols[value.op]} ${text(value.value)}`
    }
    case "date":
      return isDateInput(value) ? dateText(value, locale) : String(value)
    case "dateRange": {
      if (!isRecord(value)) return String(value)
      const range = {
        from: isDateInput(value.from) ? value.from : undefined,
        to: isDateInput(value.to) ? value.to : undefined,
      }
      const from = dateText(range.from, locale)
      const to = dateText(range.to, locale)
      if (range.from !== undefined && range.to !== undefined) return `${from} – ${to}`
      return range.from === undefined ? `≤ ${to}` : `≥ ${from}`
    }
    default:
      return String(value)
  }
}

type FilterChipsProps<S extends FilterSchema> = {
  /** The fields offered, in order. Default: every field but the search field, which `FilterSearch` edits. */
  fields?: readonly (keyof S & string)[]
  /** Labels of remote option values chosen elsewhere, like ids read from the URL. */
  valueLabels?: Readonly<Record<string, string>>
  labels?: Partial<FilterChipsLabels>
  /** Writes the chips' numbers and dates, and the editors'; the page's `<html lang>` by default (`useLocale`). */
  locale?: string
  schema?: S
  controller?: PageController<FilterValues<S>>
  className?: string
}

/**
 * The filters that apply as chips, and what's left to add: a button each while there are three or fewer, an "Add
 * filter" menu past that. Picks apply at once; typed values on Enter or when the chip's editor closes. */
function FilterChips<S extends FilterSchema>({
  fields,
  valueLabels: knownLabels,
  labels: labelOverrides,
  locale: localeProp,
  className,
  ...props
}: FilterChipsProps<S>) {
  const { schema, controller, state } = useFilterScope(props)
  const labels = { ...filterChipsLabels, ...labelOverrides }
  const locale = useLocale(localeProp)
  const searchKey = searchFieldOf(schema)
  const offered = fields ?? Object.keys(schema).filter((key) => key !== searchKey)
  const values = state.filter as Record<string, unknown>
  const [editing, setEditing] = useState<{ key: string; draft: unknown } | null>(null)
  const [chosenLabels, setValueLabels] = useState<Record<string, string>>({})
  const valueLabels = { ...knownLabels, ...chosenLabels }
  const [orderAddedHere, setOrderAddedHere] = useState<readonly string[]>([])
  const addButtons = useRef(new Map<string, HTMLButtonElement>())

  const active = activeFilterKeys(schema, state.filter).filter((key) => offered.includes(key))
  const shown = [...new Set([...orderAddedHere, ...Object.keys(values), ...(editing ? [editing.key] : [])])].filter(
    (key) => active.includes(key) || editing?.key === key,
  )
  const available = offered.filter((key) => !shown.includes(key))

  const apply = (key: string, value: unknown) => {
    // Workaround: the controller's filter type is invariant, so it can't widen to a record of what each field's editor produced.
    assumeType<PageController<Record<string, unknown>>>(controller).setFilterValue(key, value)
  }

  // Spec: a removed chip sends focus to the button that adds it back on the next frame, unless an editor opens first: taking focus from
  // it would close it.
  const refocus = useRef<number | undefined>(undefined)
  const refocusAddLater = (key: string) => {
    refocus.current = requestAnimationFrame(() => {
      const button = addButtons.current.get(key) ?? addButtons.current.get(menuKey)
      button?.focus()
    })
  }
  const keepAddButton = (key: string) => (button: HTMLButtonElement | null) => {
    if (button) addButtons.current.set(key, button)
    else addButtons.current.delete(key)
  }
  const add = (key: string) => {
    setOrderAddedHere([...shown, key])
    startEditing(key, undefined)
  }
  const startEditing = (key: string, draft: unknown) => {
    if (refocus.current !== undefined) cancelAnimationFrame(refocus.current)
    setEditing({ key, draft })
  }

  const close = (key: string) => {
    if (editing?.key !== key) return
    apply(key, editing.draft)
    setEditing(null)
    const chipGoesAway = !isActiveValue(editing.draft)
    if (chipGoesAway) refocusAddLater(key)
  }

  return (
    <FilterBar
      label={labels.toolbar}
      isFiltered={active.length > 0}
      onReset={() => {
        setEditing(null)
        setOrderAddedHere([])
        for (const key of active) apply(key, undefined)
      }}
      labels={{ reset: labels.reset }}
      className={className}
    >
      {shown.map((key) => {
        const field: FilterFieldDefinition | undefined = schema[key]
        if (!field) return null
        const open = editing?.key === key
        const value = open ? editing.draft : values[key]
        const summary = summarizeFilter(field, values[key], labels, valueLabels, locale)
        return (
          <span key={key} data-slot="filter-chip" className="inline-flex items-center">
            <Popover
              open={open}
              onOpenChange={(next) => {
                if (next) startEditing(key, values[key])
                else close(key)
              }}
            >
              <FilterBarButton
                render={<PopoverTrigger />}
                data-active={isActiveValue(values[key]) ? "" : undefined}
                className="max-w-64 rounded-e-none border-e-0 data-active:border-input-strong"
              >
                <span className="truncate">{labels.chip(field.label, summary)}</span>
              </FilterBarButton>
              <PopoverContent align="start" className="w-80">
                <FilterField
                  field={field}
                  value={value}
                  labels={labels.field}
                  locale={locale}
                  valueLabels={valueLabels}
                  onValueChange={(next) => {
                    setEditing({ key, draft: next })
                    if (appliesAtOnce(field)) apply(key, next)
                  }}
                  onSubmit={() => {
                    close(key)
                  }}
                  onValueLabels={(found) => {
                    setValueLabels((previous) => ({ ...previous, ...found }))
                  }}
                />
              </PopoverContent>
            </Popover>
            <FilterBarButton
              size="icon"
              aria-label={labels.remove(field.label)}
              className="rounded-s-none"
              onClick={() => {
                if (open) setEditing(null)
                setOrderAddedHere(shown.filter((other) => other !== key))
                apply(key, undefined)
                refocusAddLater(key)
              }}
            >
              <XIcon />
            </FilterBarButton>
          </span>
        )
      })}
      {offered.length <= maxAddButtons &&
        available.map((key) => (
          <FilterBarButton
            key={key}
            ref={keepAddButton(key)}
            variant="ghost"
            aria-haspopup="dialog"
            aria-label={`${labels.addFilter}: ${schema[key]?.label ?? key}`}
            onClick={() => {
              add(key)
            }}
          >
            <PlusIcon />
            {schema[key]?.label}
          </FilterBarButton>
        ))}
      {offered.length > maxAddButtons && available.length > 0 && (
        <DropdownMenu onAction={add}>
          <FilterBarButton ref={keepAddButton(menuKey)} render={<MenuTrigger />} variant="ghost">
            <PlusIcon />
            {labels.addFilter}
          </FilterBarButton>
          <DropdownMenuContent>
            {available.map((key) => (
              <DropdownMenuItem key={key} value={key}>
                {schema[key]?.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </FilterBar>
  )
}

export { FilterChips, filterChipsLabels, summarizeFilter }
export type { FilterChipsLabels, FilterChipsProps }
