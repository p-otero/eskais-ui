"use client"

import { useAsyncOptions } from "@ui-sdk/react/async-options"
import {
  ComboboxChip as ComboboxChipPrimitive,
  ComboboxChipRemove as ComboboxChipRemovePrimitive,
  ComboboxChips as ComboboxChipsPrimitive,
  ComboboxStatus,
  ComboboxValue,
} from "@ui-sdk/react/combobox"
import { useRef, useState } from "react"
import { PlusIcon, XIcon } from "lucide-react"

import {
  Combobox,
  ComboboxClear,
  ComboboxContent,
  ComboboxControl,
  ComboboxCreate,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
  type ComboboxProps,
} from "@/components/ui/combobox"
import { Spinner } from "@/components/ui/spinner"
import { useLocale } from "@/lib/locale"
import { isRecord, isStringArray } from "@/lib/narrow"
import { formatCount, type PageSource, SourcePosition } from "@/lib/page-source"
import { cn } from "@/lib/utils"
import { ChangeReason } from "@/lib/change-reason"
import { RequestStatus } from "@/lib/request-status"

type ServerComboboxLabels = {
  trigger: string
  clear: string
  remove: (label: string) => string
  /** The status region while the first results or more load. */
  loading: string
  error: string
  /** Shown in the list when nothing matches. */
  empty: (query: string) => string
  /** The status region once results are in, the count in `locale`. */
  count: (count: number, hasMore: boolean, locale?: string) => string
  /** The option that creates what's typed. */
  create: (query: string) => string
  creating: (query: string) => string
}

const serverComboboxLabels: ServerComboboxLabels = {
  trigger: "Show options",
  clear: "Clear",
  remove: (label) => `Remove ${label}`,
  loading: "Loading…",
  error: "Couldn't load options",
  empty: (query) => (query === "" ? "No options" : `Nothing matches “${query}”`),
  count: (count, hasMore, locale) =>
    `${formatCount(count, locale)}${hasMore ? "+" : ""} ${count === 1 ? "option" : "options"}`,
  create: (query) => `Create “${query}”`,
  creating: (query) => `Creating “${query}”…`,
}

type Option = { value: string; label: string }

const noLabels: Readonly<Record<string, string>> = {}

const isOption = (item: unknown): item is Option =>
  isRecord(item) && typeof item.value === "string" && typeof item.label === "string"

/**
 * Offers to create what's typed when no option's label matches it. `onCreate` saves it (a promise marks the option
 * pending) and selects the new value itself; a rejection shows its message under the option.
 */
type ServerComboboxCreate = {
  onCreate: (query: string) => unknown
  /** How many characters the text needs first. Default 1. */
  minLength?: number
}

/** What a change chose, by label: an id's label is only known once its option has loaded. */
type ServerComboboxChange = { labels: Readonly<Record<string, string>> }

type ServerComboboxBaseProps<T> = {
  source: PageSource<T, { q?: string }>
  getLabel: (item: T) => string
  /** The value an item stores. Default: the source's `getId`. */
  getValue?: (item: T) => string
  /** Labels of values chosen before their options load, like ids read from the URL. */
  valueLabels?: Readonly<Record<string, string>>
  /**
   * `valueLabels` are still loading: a value without a label shows nothing, with `labels.loading` in its place, rather
   * than the value itself, which may be an id. Once false, such a value shows as it is.
   */
  valuesLoading?: boolean
  "aria-label"?: string
  placeholder?: string
  pageSize?: number
  /** How long typing must pause before a search, in ms. Default 250. */
  debounce?: number
  disabled?: boolean
  labels?: Partial<ServerComboboxLabels>
  /** Writes the count in the status; the page's `<html lang>` by default (`useLocale`). */
  locale?: string
  create?: ServerComboboxCreate
  /** Opens and closes the list, and focuses the input, from outside. */
  controller?: ComboboxProps["controller"]
  onOpenChange?: ComboboxProps["onOpenChange"]
  /** Sends the chosen value, or values, with the form it's in. */
  name?: string
  className?: string
}

type ServerComboboxSingleProps<T> = ServerComboboxBaseProps<T> & {
  multiple?: false
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (value: string | null, change: ServerComboboxChange) => void
}

type ServerComboboxMultipleProps<T> = ServerComboboxBaseProps<T> & {
  multiple: true
  value?: readonly string[]
  defaultValue?: readonly string[]
  onValueChange?: (value: string[], change: ServerComboboxChange) => void
}

type ServerComboboxProps<T> = ServerComboboxSingleProps<T> | ServerComboboxMultipleProps<T>

const chipClassName =
  "inline-flex max-w-full shrink-0 items-center gap-inline rounded-control border border-transparent bg-secondary px-inset-chip py-inset-chip text-xs font-medium text-secondary-foreground data-highlighted:item-highlight"
const chipRemoveClassName =
  "touch-target inline-flex size-3.5 shrink-0 cursor-pointer items-center justify-center rounded-full opacity-70 hover:opacity-100 [&>svg]:size-3"

/**
 * A Combobox whose options come from a `PageSource`, searched on the server as you type: requests wait for typing
 * to pause and are aborted when replaced, the next page loads when the list scrolls to its end, and the server's
 * order is kept (`filter={false}`). With `multiple`, choices show as chips.
 */
function ServerCombobox<T>({ className, locale: localeProp, ...props }: ServerComboboxProps<T>) {
  const locale = useLocale(localeProp)
  const {
    source,
    getLabel,
    getValue: getValueProp,
    valueLabels,
    valuesLoading = false,
    placeholder,
    pageSize = 20,
    debounce = 250,
    disabled,
    create,
  } = props
  const getValue = getValueProp ?? ((item: T) => source.getId(item))
  const labels = { ...serverComboboxLabels, ...props.labels }
  const cursors = useRef(new Map<number, string | null>())
  const known = useRef(new Map<string, string>())
  const [chosenLabels, setChosenLabels] = useState(noLabels)
  const [ownValue, setOwnValue] = useState(props.multiple ? null : (props.defaultValue ?? null))

  const options = useAsyncOptions<Option>(
    async (query, { signal, page }) => {
      if (page === 0) cursors.current = new Map([[0, null]])
      const position =
        source.capabilities.position === SourcePosition.cursor
          ? { cursor: cursors.current.get(page) ?? null, direction: "forward" as const }
          : { page: page + 1 }
      const result = await source.fetchPage(
        { filter: query.trim() === "" ? {} : { q: query.trim() }, sort: [], size: pageSize, position },
        { signal },
      )
      if (result.nextCursor) cursors.current.set(page + 1, result.nextCursor)
      const items = result.items.map((item) => ({ value: getValue(item), label: getLabel(item) }))
      for (const item of items) known.current.set(item.value, item.label)
      return { items, hasMore: result.hasMore ?? (result.nextCursor ?? null) !== null }
    },
    { debounce, immediate: true },
  )

  const labelOf = (value: string) => known.current.get(value) ?? valueLabels?.[value] ?? (valuesLoading ? "" : value)
  const changeOf = (values: readonly string[]): ServerComboboxChange => ({
    labels: Object.fromEntries(values.map((value) => [value, labelOf(value)])),
  })

  // Spec: the text is a search only while it's typed. A choice, or leaving the field, writes the chosen label there,
  // and the list opened again offers every option, not only the chosen one.
  const searchFor = (query: string) => {
    if (query !== "" || options.query !== "") options.setQuery(query)
  }

  const onOpenChange: ComboboxProps["onOpenChange"] = (open, details) => {
    props.onOpenChange?.(open, details)
    if (!open && !details.canceled) searchFor("")
  }

  const root = {
    items: options.items,
    filter: false as const,
    status: options.status,
    disabled,
    controller: props.controller,
    onOpenChange,
    name: props.name,
    itemToLabel: labelOf,
    onQueryChange: (query: string) => {
      options.setQuery(query)
    },
    onLoadMore: options.loadMore,
  }

  const list = (
    <ComboboxContent>
      <ComboboxStatus className="sr-only">
        {(state) =>
          state.status === RequestStatus.error
            ? labels.error
            : state.loading
              ? labels.loading
              : labels.count(state.count, options.hasMore, locale)
        }
      </ComboboxStatus>
      <ComboboxEmpty>{(state) => (state.empty && !state.loading ? labels.empty(state.query) : null)}</ComboboxEmpty>
      <ComboboxList>
        {(state) => (
          <>
            {state.items.filter(isOption).map((option) => (
              <ComboboxItem key={option.value} value={option.value} label={option.label}>
                {option.label}
                <ComboboxItemIndicator />
              </ComboboxItem>
            ))}
            {create ? (
              <ComboboxCreate onCreate={create.onCreate} minLength={create.minLength ?? 1}>
                {(option) => (
                  <>
                    {option.pending ? <Spinner size="md" /> : <PlusIcon aria-hidden />}
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate">
                        {option.pending ? labels.creating(option.query) : labels.create(option.query)}
                      </span>
                      {option.error === undefined || option.error === null ? null : (
                        <span data-slot="combobox-create-error" className="text-caption text-destructive">
                          {option.error instanceof Error ? option.error.message : labels.error}
                        </span>
                      )}
                    </span>
                  </>
                )}
              </ComboboxCreate>
            ) : null}
          </>
        )}
      </ComboboxList>
    </ComboboxContent>
  )

  if (props.multiple) {
    return (
      <Combobox<string, true>
        {...root}
        multiple
        value={props.value === undefined ? undefined : [...props.value]}
        defaultValue={props.defaultValue === undefined ? undefined : [...props.defaultValue]}
        onValueChange={(value) => props.onValueChange?.(value, changeOf(value))}
      >
        <ComboboxControl className={cn("h-auto min-h-field-control flex-wrap py-inline", className)}>
          <ComboboxChipsPrimitive className="flex min-w-0 flex-1 flex-wrap items-center gap-inline">
            <ComboboxValue>
              {(state) =>
                (isStringArray(state.value) ? state.value : []).map((value, index) => (
                  <ComboboxChipPrimitive key={value} value={value} className={chipClassName}>
                    <span className="truncate">{state.labels[index] || labels.loading}</span>
                    <ComboboxChipRemovePrimitive
                      aria-label={labels.remove(state.labels[index] || labels.loading)}
                      className={chipRemoveClassName}
                    >
                      <XIcon strokeWidth={2.5} />
                    </ComboboxChipRemovePrimitive>
                  </ComboboxChipPrimitive>
                ))
              }
            </ComboboxValue>
            <ComboboxInput aria-label={props["aria-label"]} placeholder={placeholder} className="min-w-16 flex-1" />
          </ComboboxChipsPrimitive>
          <ComboboxTrigger aria-label={labels.trigger} tooltip={disabled === true ? false : undefined} />
        </ComboboxControl>
        {list}
      </Combobox>
    )
  }
  const value = props.value === undefined ? ownValue : props.value
  const resolving =
    valuesLoading && value !== null && valueLabels?.[value] === undefined && chosenLabels[value] === undefined
  // Workaround: UI SDK's Combobox (0.1.0-beta.25) writes a label that arrives late only over the raw value, never over
  // an empty input, but it always writes a new value's label. So it gets the value once its label is known.
  const labelledValue = resolving ? null : value
  return (
    <Combobox
      {...root}
      value={labelledValue}
      defaultValue={props.defaultValue}
      onValueChange={(next) => {
        const label = next === null ? undefined : known.current.get(next)
        if (next !== null && label !== undefined) setChosenLabels((labelled) => ({ ...labelled, [next]: label }))
        setOwnValue(next)
        props.onValueChange?.(next, changeOf(next === null ? [] : [next]))
      }}
      onQueryChange={(query, { reason }) => {
        const isTyped =
          reason === ChangeReason.inputChange ||
          (reason === ChangeReason.imperative && query !== (labelledValue === null ? "" : labelOf(labelledValue)))
        searchFor(isTyped ? query : "")
      }}
    >
      <ComboboxControl className={className}>
        <ComboboxInput
          aria-label={props["aria-label"]}
          aria-busy={resolving || undefined}
          placeholder={resolving ? labels.loading : placeholder}
        />
        <ComboboxClear aria-label={labels.clear} tooltip={disabled === true ? false : undefined} />
        <ComboboxTrigger aria-label={labels.trigger} tooltip={disabled === true ? false : undefined} />
      </ComboboxControl>
      {list}
    </Combobox>
  )
}

export { ServerCombobox, serverComboboxLabels }
export type {
  ServerComboboxChange,
  ServerComboboxCreate,
  ServerComboboxLabels,
  ServerComboboxMultipleProps,
  ServerComboboxProps,
  ServerComboboxSingleProps,
}
