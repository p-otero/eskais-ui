"use client"

import { Button } from "@ui-sdk/react/button"
import { useRef, useState, type ComponentProps } from "react"
import { PlusIcon, XIcon } from "lucide-react"

import { FilterBar, FilterBarButton } from "@/components/ui/filter-bar"
import type { FilterAddMenuProps, FilterChipEditorProps } from "@/components/ui/filter-chip-editor"
import { filterFieldLabels, type FilterFieldLabels } from "@/components/ui/filter-field-labels"
import type { FilterDistribution } from "@/components/ui/filter-field"
import { appliesAtOnce, maxAddButtons } from "@/components/ui/filter-rules"
import { useFilterScope } from "@/components/ui/filter-scope"
import { LazyRetry } from "@/components/ui/lazy-retry"
import { LazyStatus, LoadStart, lazyModule, preloadOn, statusOf } from "@/components/ui/use-lazy-module"
import { useLazyTrigger } from "@/components/ui/use-lazy-trigger"
import { useFilterControls } from "@/components/ui/use-filter-controls"
import {
  activeFilterKeys,
  type DateInput,
  type FilterField as FilterFieldDefinition,
  FilterFieldKind,
  type FilterSchema,
  type FilterValues,
  isActiveValue,
  isDateInput,
  isNumberFilter,
  searchFieldOf,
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

// Perf: the chips and the buttons that add one are in the first screen; the popover, the menu and the fields' controls
// load once the page is idle, or when a person points at, focuses or presses one.
const editorPart = lazyModule(() => import("@/components/ui/filter-chip-editor"), { start: LoadStart.idle })
const editorParts = [editorPart]

const loadControls = (schema: FilterSchema, distributions?: Readonly<Partial<Record<string, FilterDistribution>>>) => {
  editorPart.load().then(
    ({ loadFilterControls }) => {
      loadFilterControls(schema, distributions)
    },
    () => {},
  )
}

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
        field.kind === FilterFieldKind.options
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

function ChipEditor({ onFailed, ...props }: FilterChipEditorProps & { onFailed: () => void }) {
  const { loaded, trigger } = useLazyTrigger(editorPart, {
    onPress: () => {
      props.onOpenChange(true)
    },
    onFailed,
  })
  if (loaded !== undefined) return <loaded.FilterChipEditor {...props} />
  const { onClick, ...intent } = trigger
  return (
    <FilterBarButton {...props.trigger} {...intent} render={<StandIn aria-haspopup="dialog" onClick={onClick} />} />
  )
}

function AddMenu({
  onFailed,
  buttonRef,
  ...props
}: Omit<FilterAddMenuProps, "defaultOpen"> & { onFailed: () => void }) {
  const { loaded, pressed, trigger } = useLazyTrigger(editorPart, { onFailed, opensMenu: true })
  if (loaded !== undefined) return <loaded.FilterAddMenu {...props} buttonRef={buttonRef} defaultOpen={pressed} />
  const { onClick, ...intent } = trigger
  return (
    <FilterBarButton
      ref={buttonRef}
      variant="ghost"
      {...intent}
      render={<StandIn aria-haspopup="menu" onClick={onClick} />}
    >
      {props.children}
    </FilterBarButton>
  )
}

function StandIn(props: ComponentProps<typeof Button>) {
  return <Button aria-expanded={false} {...props} />
}

type FilterChipsProps<S extends FilterSchema> = {
  /** The fields offered, in order. Default: every field but the search field, which `FilterSearch` edits. */
  fields?: readonly (keyof S & string)[]
  /** Labels of remote option values chosen elsewhere, like ids read from the URL. */
  valueLabels?: Readonly<Record<string, string>>
  labels?: Partial<FilterChipsLabels>
  /** Writes the chips' numbers and dates, and the editors'; the page's `<html lang>` by default (`useLocale`). */
  locale?: string
  /** Number fields to show as a range over a histogram, by key: `{ price: { buckets } }`, counted with the other filters. */
  distributions?: Readonly<Partial<Record<keyof S & string, FilterDistribution>>>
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
  distributions,
  className,
  ...props
}: FilterChipsProps<S>) {
  const { schema, controller, state } = useFilterScope(props)
  useFilterControls((loaded) => {
    loadControls(loaded, distributions)
  }, schema)
  const labels = { ...filterChipsLabels, ...labelOverrides }
  const locale = useLocale(localeProp)
  const searchKey = searchFieldOf(schema)
  const offered = fields ?? Object.keys(schema).filter((key) => key !== searchKey)
  const values = state.filter as Record<string, unknown>
  const [editing, setEditing] = useState<{ key: string; draft: unknown } | null>(null)
  const [chosenLabels, setValueLabels] = useState<Record<string, string>>({})
  const valueLabels = { ...knownLabels, ...chosenLabels }
  const [failed, setFailed] = useState(false)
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
  const couldNotLoad = () => {
    setFailed(true)
  }
  const add = (key: string) => {
    setOrderAddedHere([...shown, key])
    startEditing(key, undefined)
  }
  const addOnceLoaded = (key: string) => {
    if (statusOf(editorParts) !== LazyStatus.ready)
      return editorPart.load().then(
        () => {
          add(key)
        },
        (error: unknown) => {
          couldNotLoad()
          throw error
        },
      )
    add(key)
    return undefined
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
        const distribution: FilterDistribution | undefined = distributions?.[key]
        return (
          <span key={key} data-slot="filter-chip" className="inline-flex items-center">
            <ChipEditor
              open={open}
              onOpenChange={(next) => {
                if (next) startEditing(key, values[key])
                else close(key)
              }}
              onFailed={couldNotLoad}
              trigger={{
                "data-active": isActiveValue(values[key]) ? "" : undefined,
                className: "max-w-64 rounded-e-none border-e-0 data-active:border-input-strong",
                children: <span className="truncate">{labels.chip(field.label, summary)}</span>,
              }}
              field={field}
              value={value}
              labels={labels.field}
              locale={locale}
              valueLabels={valueLabels}
              distribution={distribution}
              onValueChange={(next) => {
                setEditing({ key, draft: next })
                if (appliesAtOnce(field, distribution)) apply(key, next)
              }}
              onSubmit={() => {
                close(key)
              }}
              onValueLabels={(found) => {
                setValueLabels((previous) => ({ ...previous, ...found }))
              }}
            />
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
            aria-label={`${labels.addFilter}: ${schema[key]?.label ?? key}`}
            {...preloadOn(editorPart)}
            render={<Button aria-haspopup="dialog" onClick={() => addOnceLoaded(key)} />}
          >
            <PlusIcon />
            {schema[key]?.label}
          </FilterBarButton>
        ))}
      {offered.length > maxAddButtons && available.length > 0 && (
        <AddMenu
          buttonRef={keepAddButton(menuKey)}
          onAdd={add}
          onFailed={couldNotLoad}
          items={available.map((key) => ({ value: key, label: schema[key]?.label }))}
        >
          <PlusIcon />
          {labels.addFilter}
        </AddMenu>
      )}
      {failed && statusOf(editorParts) !== LazyStatus.ready ? (
        <LazyRetry modules={editorParts} labels={{ ...filterFieldLabels, ...labels.field }} />
      ) : null}
    </FilterBar>
  )
}

export { FilterChips, filterChipsLabels, summarizeFilter }
export type { FilterChipsLabels, FilterChipsProps }
