"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import { failedError, whenKnown } from "@eskais/app-sdk/blocks"
import { sessionScope } from "@eskais/app-sdk"
import { CreateMode } from "@eskais/app-sdk"
import {
  DecisionKind,
  FormStage,
  RefusalKind,
  ResourceAction,
  type Decision,
  type Resource,
  type Session,
} from "@eskais/app-sdk"
import { invalidateResource } from "@eskais/app-sdk/react"
import { resourceDetailKey } from "@eskais/app-sdk/blocks/react"
import { useAgentSession } from "@eskais/app-sdk/react"
import { useDataLayer, useResourceLayer, useResourceMutations, useResourceOptions } from "@eskais/app-sdk/react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { createContext, use, useState } from "react"

import { formControlAdapters } from "@/components/ui/field"
import { Select } from "@/components/ui/select"
import {
  ServerCombobox,
  type ServerComboboxChange,
  type ServerComboboxLabels,
  type ServerComboboxProps,
} from "@/components/ui/server-combobox"
import { checkedValues } from "@/components/ui/resource-agent"
import { useResourceSource } from "@/components/ui/resource-kit"
import { resourceQuickCreate, type ResourceQuickCreateHandle } from "@/components/ui/resource-primitive"
import { isRecord } from "@/lib/narrow"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

const { Root: QuickCreateRoot } = createParts(resourceQuickCreate, { root: "span" })

type QuickCreateOpener = <T, Id, F>(request: QuickCreateRequest<T, Id, F>) => Promise<void>

type QuickCreateRequest<T, Id, F> = {
  resource: Resource<T, Id, F>
  defaults: Partial<T>
  onSaved: (row: T) => void
}

const ResourceQuickCreateContext = createContext<QuickCreateOpener | null>(null)

type ResourceComboboxBaseProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  filter?: Partial<F>
  /** What names a record, among the options and once chosen: the resource's `title` by default. */
  getLabel?: ((row: T) => string) | undefined
  placeholder?: string
  disabled?: boolean
  "aria-label"?: string
  labels?: Partial<ServerComboboxLabels>
  /**
   * Offers "Create “x”" when nothing matches what's typed, if the session may create: `true` or `CreateMode.text`
   * creates it from the text at once, `CreateMode.form` opens a quick-create form filled with it (inside a
   * `ResourceForm`, or under `ResourceQuickCreate`). The new record is then chosen.
   */
  create?: boolean | CreateMode
  /** A new record's values from the text: the resource's `titleField` by default. */
  createValues?: (text: string) => Partial<T>
  onCreated?: (row: T) => void
  /**
   * Titles of chosen ids already at hand, by id: what the edited row embeds under its relation. A chosen id without
   * one is read from the query cache or through the service, and shows a loading state meanwhile, never the id.
   */
  valueLabels?: Readonly<Record<string, string>>
  /**
   * For a small resource: every matching row read once (`useResourceOptions`) and offered in a `Select`, not searched
   * on the server. `create` doesn't apply.
   */
  all?: boolean
  controller?: ServerComboboxProps<T>["controller"]
  onOpenChange?: ServerComboboxProps<T>["onOpenChange"]
  /** Sends the chosen id (its key), or ids, with the form it's in. */
  name?: string
  className?: string
}

type ResourceComboboxProps<T, Id, F> = ResourceComboboxBaseProps<T, Id, F> &
  (
    | {
        multiple?: false | undefined
        /** The chosen id, held by you; without it the combobox keeps its own, from `defaultValue`. */
        value?: Id | null
        defaultValue?: Id | null
        /** `change.labels` has the chosen record's title by its id, when it was chosen from the search. */
        onValueChange?: (value: Id | null, change?: ServerComboboxChange) => void
      }
    | {
        multiple: true
        value?: readonly Id[]
        defaultValue?: readonly Id[]
        onValueChange?: (value: Id[], change?: ServerComboboxChange) => void
      }
  )

const none: readonly string[] = []
const noLabels: Readonly<Record<string, string>> = {}

function useChosenLabels<T, Id, F>(
  resource: Resource<T, Id, F>,
  getLabel: (row: T) => string,
  ids: readonly string[],
  given: Readonly<Record<string, string>> | undefined,
) {
  const { session } = useDataLayer()
  const client = useQueryClient()
  const scope = sessionScope(session)
  const cached: Record<string, string> = {}
  const missing: string[] = []
  for (const id of ids) {
    const known = given?.[id]
    const row = known === undefined ? client.getQueryData<T>(resourceDetailKey(resource, id, scope)) : undefined
    if (known !== undefined) cached[id] = known
    else if (row !== undefined) cached[id] = getLabel(row)
    else missing.push(id)
  }
  const result = useQuery({
    queryKey: [...resourceDetailKey(resource, "many", scope), missing],
    queryFn: async ({ signal }) => {
      const parsed = missing.map((id) => resource.parseId(id))
      return whenKnown(session, signal, () =>
        resource.service.getMany
          ? resource.service.getMany(parsed, { signal, session })
          : Promise.all(parsed.map((id) => resource.service.get(id, { signal, session }))),
      )
    },
    enabled: missing.length > 0,
    staleTime: resource.staleTime,
  })
  const read = Object.fromEntries((result.data ?? []).map((row) => [resource.idKey(resource.idOf(row)), getLabel(row)]))
  return { labels: { ...cached, ...read }, isLoading: missing.length > 0 && result.isPending }
}

function modeOf(create: ResourceComboboxBaseProps<unknown, unknown, unknown>["create"]) {
  if (create === true) return CreateMode.text
  if (create === false || create === undefined) return undefined
  return create
}

function useQuickCreate<T, Id, F>(
  resource: Resource<T, Id, F>,
  props: Pick<ResourceComboboxBaseProps<T, Id, F>, "create" | "createValues" | "onCreated">,
  getLabel: (row: T) => string,
  choose: (id: string) => void,
) {
  const { labels, session, locale, errors } = useResourceLayer(resource)
  const agentSession = useAgentSession()
  const mutations = useResourceMutations(resource)
  const client = useQueryClient()
  const openForm = use(ResourceQuickCreateContext)
  const [created, setCreated] = useState<Readonly<Record<string, string>>>(noLabels)
  const mode = modeOf(props.create)
  const refusedTo = (as: Session | undefined) =>
    decisionReason(resource.check(ResourceAction.create, undefined, { session: as, notAllowed: labels.notAllowed }))
  const valuesOf = (text: string) => props.createValues?.(text) ?? resource.inputFromText(text)

  const accept = (row: T) => {
    const id = resource.idKey(resource.idOf(row))
    client.setQueryData(resourceDetailKey(resource, id, sessionScope(session)), row)
    void invalidateResource(client, resource)
    setCreated((known) => ({ ...known, [id]: getLabel(row) }))
    choose(id)
    props.onCreated?.(row)
    return { id, title: getLabel(row) }
  }

  const save = async (values: unknown, as: Session | undefined) => {
    const valid = await checkedValues(resource, FormStage.create, values, { session: as, labels })
    try {
      return accept(await mutations.create(resource.inputOf(valid), { session: as }))
    } catch (error) {
      throw failedError("create", errors.text(errors.classify(error), locale, labels.errors), error)
    }
  }

  const fromText = async (text: string, as: Session | undefined) => {
    const trimmed = text.trim()
    if (trimmed === "")
      throw new ActionRefusedError(
        "create",
        { kind: DecisionKind.denied, code: RefusalKind.unavailable, reason: labels.refusals.emptyText },
        labels.refusal,
      )
    const values = valuesOf(trimmed)
    if (values === undefined)
      throw new ActionRefusedError("create", {
        kind: DecisionKind.denied,
        code: RefusalKind.unavailable,
        reason: "no field takes the text; pass values",
      })
    return save(values, as)
  }

  const onCreate = async (text: string) => {
    if (mode === CreateMode.form && openForm) {
      await openForm({ resource, defaults: valuesOf(text.trim()) ?? {}, onSaved: accept })
      return
    }
    await fromText(text, session)
  }

  const handle: ResourceQuickCreateHandle = {
    refusal: labels.refusal,
    gate: () => refusedTo(agentSession),
    create(args) {
      if (isRecord(args) && isRecord(args.values)) return save(args.values, agentSession)
      const text = isRecord(args) ? args.text : args
      if (typeof text !== "string")
        throw new ActionRefusedError("create", {
          kind: DecisionKind.denied,
          code: RefusalKind.unavailable,
          reason: "it needs { text } or { values }",
        })
      return fromText(text, agentSession)
    },
  }

  return {
    enabled: mode !== undefined && refusedTo(session) === undefined,
    offered: mode !== undefined,
    onCreate,
    handle,
    created,
    groupLabel: labels.quickCreate(resource.label(1)),
  }
}

function ResourceSelect<T, Id, F>(props: ResourceComboboxProps<T, Id, F>) {
  const { resource } = useResourceLayer(props.resource)
  const { options } = useResourceOptions(resource, {
    ...(props.filter === undefined ? {} : { filter: props.filter }),
    ...(props.getLabel === undefined ? {} : { label: props.getLabel }),
  })
  const shared = {
    options,
    disabled: props.disabled,
    placeholder: props.placeholder,
    "aria-label": props["aria-label"],
    name: props.name,
  }
  if (props.multiple === true) {
    const { onValueChange } = props
    return (
      <Select<string, true>
        {...shared}
        multiple
        value={props.value?.map((id) => resource.idKey(id)) ?? []}
        onValueChange={(next) => onValueChange?.(next.map((id) => resource.parseId(id)))}
      />
    )
  }
  const { onValueChange } = props
  return (
    <Select
      {...shared}
      value={props.value === undefined || props.value === null ? null : resource.idKey(props.value)}
      onValueChange={(next) => onValueChange?.(next === null ? null : resource.parseId(next))}
    />
  )
}

/**
 * A `ServerCombobox` over a resource, searched on the server. What's chosen shows by its `title` even when it isn't
 * in the loaded page, read with `getMany` (or `get`). With `all`, a `Select` of every row of a small resource.
 */
function ResourceCombobox<T, Id, F>(props: ResourceComboboxProps<T, Id, F>) {
  const [one, setOne] = useState(props.multiple === true ? undefined : props.defaultValue)
  const [many, setMany] = useState(props.multiple === true ? props.defaultValue : undefined)
  const held: ResourceComboboxProps<T, Id, F> =
    props.multiple === true
      ? {
          ...props,
          multiple: true,
          value: props.value === undefined ? many : props.value,
          onValueChange: (next: Id[], change?: ServerComboboxChange) => {
            setMany(next)
            props.onValueChange?.(next, change)
          },
        }
      : {
          ...props,
          multiple: false,
          value: props.value === undefined ? one : props.value,
          onValueChange: (next: Id | null, change?: ServerComboboxChange) => {
            setOne(next)
            props.onValueChange?.(next, change)
          },
        }
  return held.all === true ? <ResourceSelect {...held} /> : <ServerResourceCombobox {...held} />
}

function ServerResourceCombobox<T, Id, F>(props: ResourceComboboxProps<T, Id, F>) {
  const { filter, placeholder, disabled, labels: own } = props
  const { labels: text, resource } = useResourceLayer(props.resource)
  const source = useResourceSource(resource, filter)
  const name = props["aria-label"]
  const getLabel = props.getLabel ?? ((row: T) => resource.title(row))
  const ids =
    props.multiple === true
      ? (props.value?.map((id) => resource.idKey(id)) ?? none)
      : props.value === undefined || props.value === null
        ? none
        : [resource.idKey(props.value)]
  const choose = (id: string) => {
    if (props.multiple === true) {
      if (!ids.includes(id)) props.onValueChange?.([...ids, id].map((entry) => resource.parseId(entry)))
    } else props.onValueChange?.(resource.parseId(id))
  }
  const quick = useQuickCreate(resource, props, getLabel, choose)
  const chosen = useChosenLabels(resource, getLabel, ids, props.valueLabels)
  const valueLabels = quick.created === noLabels ? chosen.labels : { ...quick.created, ...chosen.labels }
  const labels = {
    ...text.controls.combobox,
    loading: text.loading,
    create: text.createOption,
    creating: text.creatingOption,
    ...own,
  }
  const shared = {
    source,
    getLabel,
    placeholder,
    disabled,
    labels,
    valueLabels,
    valuesLoading: chosen.isLoading,
    "aria-label": name,
    name: props.name,
    controller: props.controller,
    onOpenChange: props.onOpenChange,
    // oxlint-disable-next-line shadcn/require-static-classes -- the caller's className, passed through
    className: props.className,
    ...(quick.enabled ? { create: { onCreate: quick.onCreate } } : {}),
  }
  const agent = quick.offered ? (
    <QuickCreateRoot handle={quick.handle} aria-label={quick.groupLabel} className="sr-only" />
  ) : null
  if (props.multiple === true) {
    const { onValueChange } = props
    return (
      <>
        <ServerCombobox
          {...shared}
          multiple
          value={ids}
          onValueChange={(next, change) =>
            onValueChange?.(
              next.map((id) => resource.parseId(id)),
              change,
            )
          }
        />
        {agent}
      </>
    )
  }
  const { onValueChange } = props
  return (
    <>
      <ServerCombobox
        {...shared}
        value={ids[0] ?? null}
        onValueChange={(next, change) => onValueChange?.(next === null ? null : resource.parseId(next), change)}
      />
      {agent}
    </>
  )
}

formControlAdapters.set(ResourceCombobox, { value: "value", change: "onValueChange" })

export { ResourceCombobox, ResourceQuickCreateContext }
export type { QuickCreateOpener, QuickCreateRequest, ResourceComboboxProps }
