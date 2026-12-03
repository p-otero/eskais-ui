"use client"

import type { Resource } from "@eskais/app-sdk"
import { resourceDetailKey, useDataLayer } from "@eskais/app-sdk/react"
import { useQuery } from "@tanstack/react-query"

import { formControlAdapters } from "@/components/ui/form"
import { ServerCombobox, type ServerComboboxLabels } from "@/components/ui/server-combobox"
import { useResourceSource } from "@/components/ui/resource-kit"

type ResourceComboboxBaseProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  /** A fixed filter for the options, like `{ active: true }`. */
  filter?: Partial<F>
  placeholder?: string
  disabled?: boolean
  "aria-label"?: string
  labels?: Partial<ServerComboboxLabels>
}

type ResourceComboboxProps<T, Id, F> = ResourceComboboxBaseProps<T, Id, F> &
  (
    | { multiple?: false | undefined; value?: Id | null; onValueChange?: (value: Id | null) => void }
    | { multiple: true; value?: readonly Id[]; onValueChange?: (value: Id[]) => void }
  )

const none: readonly string[] = []

function useChosenLabels<T, Id, F>(resource: Resource<T, Id, F>, ids: readonly string[]) {
  const { session } = useDataLayer()
  const result = useQuery({
    queryKey: [...resourceDetailKey(resource, "many"), ids],
    queryFn: async ({ signal }) => {
      const parsed = ids.map((id) => resource.parseId(id))
      const rows = resource.service.getMany
        ? await resource.service.getMany(parsed, { signal, session })
        : await Promise.all(parsed.map((id) => resource.service.get(id, { signal, session })))
      return Object.fromEntries(rows.map((row) => [resource.idKey(resource.idOf(row)), resource.title(row)]))
    },
    enabled: ids.length > 0,
    staleTime: resource.staleTime,
  })
  return result.data
}

/**
 * A `ServerCombobox` over a resource: searched on the server as you type, each option its `title`. What's chosen
 * shows by name even when it isn't in the loaded page, read with `getMany` (or `get`).
 */
function ResourceCombobox<T, Id, F>(props: ResourceComboboxProps<T, Id, F>) {
  const { resource, filter, placeholder, disabled, labels } = props
  const source = useResourceSource(resource, filter)
  const name = props["aria-label"]
  const getLabel = (row: T) => resource.title(row)
  if (props.multiple === true) {
    const { value, onValueChange } = props
    const ids = value?.map((id) => resource.idKey(id)) ?? none
    return (
      <MultipleCombobox
        resource={resource}
        source={source}
        ids={ids}
        getLabel={getLabel}
        onChange={(next) => onValueChange?.(next.map((id) => resource.parseId(id)))}
        placeholder={placeholder}
        disabled={disabled}
        label={name}
        labels={labels}
      />
    )
  }
  const { value, onValueChange } = props
  const id = value === undefined || value === null ? null : resource.idKey(value)
  return (
    <SingleCombobox
      resource={resource}
      source={source}
      id={id}
      getLabel={getLabel}
      onChange={(next) => onValueChange?.(next === null ? null : resource.parseId(next))}
      placeholder={placeholder}
      disabled={disabled}
      label={name}
      labels={labels}
    />
  )
}

type InnerProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  source: ReturnType<typeof useResourceSource<T, Id, F>>
  getLabel: (row: T) => string
  placeholder: string | undefined
  disabled: boolean | undefined
  label: string | undefined
  labels: Partial<ServerComboboxLabels> | undefined
}

function SingleCombobox<T, Id, F>({
  resource,
  id,
  onChange,
  label,
  ...rest
}: InnerProps<T, Id, F> & { id: string | null; onChange: (id: string | null) => void }) {
  const valueLabels = useChosenLabels(resource, id === null ? none : [id])
  return (
    <ServerCombobox
      {...rest}
      aria-label={label}
      value={id}
      valueLabels={valueLabels}
      onValueChange={(next) => onChange(next)}
    />
  )
}

function MultipleCombobox<T, Id, F>({
  resource,
  ids,
  onChange,
  label,
  ...rest
}: InnerProps<T, Id, F> & { ids: readonly string[]; onChange: (ids: string[]) => void }) {
  const valueLabels = useChosenLabels(resource, ids)
  return (
    <ServerCombobox
      {...rest}
      multiple
      aria-label={label}
      value={ids}
      valueLabels={valueLabels}
      onValueChange={(next) => onChange(next)}
    />
  )
}

formControlAdapters.set(ResourceCombobox, { value: "value", change: "onValueChange" })

export { ResourceCombobox }
export type { ResourceComboboxProps }
