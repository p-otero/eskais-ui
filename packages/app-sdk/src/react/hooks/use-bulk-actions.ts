"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useSyncExternalStore } from "react"

import { actionTargetOf, type ActionOn } from "../../action/action-on.ts"
import { isBulkResult } from "../../action/bulk.ts"
import { ResourceAction, SelectionKind, TargetKind } from "../../core/constants.ts"
import { deniedDecision, isAllowed } from "../../core/decision.ts"
import type { Target } from "../../core/contracts.ts"
import type { AnyAction } from "../../action/action.ts"
import type { Resource } from "../../resource/resource-types.ts"
import type { View } from "../../view/view-types.ts"
import { actionOfEntry, entryItems, itemOf, ResourceItem, type ActionItem } from "../action-items.ts"
import { doneOf, errorEventOf, type ActionEntryLike } from "../../action/action-done.ts"
import type { AppError } from "../../errors/define-errors.ts"
import { useResourceLayer } from "../data-layer.tsx"
import { usePressState } from "./use-press-state.ts"
import type { RowActionsOptions } from "./use-row-actions.ts"
import { removalOf, type RemovalConfirm } from "../removal.ts"
import type { ActionOverrides } from "../action-notice.ts"
import { useResourceMutations } from "./use-resource.ts"

export type BulkActionsOptions<E extends ActionEntryLike = never> = ActionOverrides &
  Pick<RowActionsOptions<never, E>, "notify" | "onSuccess" | "onError"> & {
    /** How many rows match the list, for "select all that match" and a confirmation's `{count}`. */
    total?: number | undefined
    /** Lists Delete, when the service can and `can` doesn't answer `Hidden`. Default true. */
    remove?: boolean | undefined
  }

export type BulkActions<E extends ActionEntryLike> = {
  /** How many rows are selected: all that match when the selection is a query. */
  count: number
  /** Whether the selection is every row that matches the list rather than rows by id. */
  allMatching: boolean
  /** The app's bulk actions, the destructive ones last, then remove. */
  items: ActionItem<E>[]
  /** The item whose dialog is open. */
  opened: ActionItem<E> | undefined
  close: () => void
  /** What the opened action's dialog calls with its result: the rows that failed stay selected. */
  done: (result: unknown) => void
  /** What the opened action's dialog calls with its error. */
  failed: (error: AppError) => void
  /** What the app's actions run on: the selected rows, or the list's query with its count. */
  on: ActionOn<unknown>
  removal: RemovalConfirm
}

function removalTarget<T, Id, F>(resource: Resource<T, Id, F>, selected: Target<string, Partial<F>>): Target<Id, F> {
  if (selected.kind === TargetKind.ids)
    return { kind: TargetKind.ids, ids: selected.ids.map((id) => resource.parseId(id)) }
  return {
    kind: TargetKind.query,
    filter: resource.filterOf(selected.filter),
    search: selected.search,
    except: selected.except.map((id) => resource.parseId(id)),
  }
}

const noEntries: readonly never[] = []

/**
 * The selection's items: the app's bulk actions and remove, each off with why while nothing is selected or the
 * session can't. After a run the rows that failed stay selected and the others leave the selection.
 */
export function useBulkActions<T, Id, F, E extends ActionEntryLike = never>(
  given: Resource<T, Id, F>,
  view: View<T, F, Id>,
  rows: readonly T[],
  actions: readonly E[] = noEntries,
  options: BulkActionsOptions<E> = {},
): BulkActions<E> {
  const layer = useResourceLayer(given)
  const { labels, session, localeCode, resource } = layer
  const client = useQueryClient()
  const mutations = useResourceMutations(resource)
  const { opened, setOpened, pending, setPending } = usePressState()
  const read = () => view.getSnapshot()
  useSyncExternalStore((listener) => view.subscribe(listener), read, read)
  const known = view.selection.count(options.total)
  const count = known ?? options.total ?? 0
  const none = known === 0
  const on = view.selection.on(rows, options.total)
  const target = actionTargetOf(on)
  const keepFailed = (action: AnyAction | undefined, result: unknown) => {
    if (!isBulkResult(result) || result.failed.length === 0) view.selection.clear()
    else {
      const failed = new Set(result.failed.map((entry) => entry.row))
      view.selection.select(rows.filter((row) => failed.has(row)).map((row) => resource.idKey(resource.idOf(row))))
    }
    if (action !== undefined) options.onSuccess?.(doneOf<E>(action, result))
  }
  const nothing = deniedDecision(labels.refusals.nothingSelected)
  const bulk = actions.filter((entry) => actionOfEntry(entry).bulk)
  const own = entryItems(bulk, target, {
    client,
    layer,
    notify: options.notify,
    pending,
    setPending,
    open: setOpened,
    onSuccess: keepFailed,
    onError: (failed) => options.onError?.(errorEventOf<E>(failed.action, failed.error)),
    overrides: options,
  }).map((item) => (none ? itemOf<E>({ ...item, decision: nothing }, () => undefined, false) : item))
  const removable = options.remove !== false && resource.visibleFor(ResourceAction.remove, undefined, { session })
  const only = Array.isArray(on) && on.length === 1 && count === 1 ? rows.find((row) => row === on[0]) : undefined
  const removeDecision = none
    ? nothing
    : resource.check(ResourceAction.remove, undefined, { session, notAllowed: labels.notAllowed })
  const sentence = labels.selected(count, localeCode)
  const removing = removalOf({
    open: opened === ResourceItem.remove,
    setOpen: (open) => {
      setOpened(open ? ResourceItem.remove : undefined)
    },
    words: {
      title: labels.confirmRemove(sentence, count),
      description: labels.confirmRemoveDescription,
      confirmLabel: labels.confirmRemoveButton ?? labels.remove,
      cancelLabel: labels.cancel,
    },
    agentConfirm: labels.removeAgentConfirm(sentence),
    overrides: options,
    remove: async () => {
      await mutations.remove(removalTarget(resource, view.selection.target()))
      view.selection.clear()
    },
    removed:
      only === undefined
        ? labels.removed(count, resource.label(2), localeCode)
        : (resource.removedText(only) ?? labels.removedOne(resource.title(only))),
    notify: options.notify,
  })
  const items: ActionItem<E>[] = [
    ...own.filter((item) => !item.destructive),
    ...own.filter((item) => item.destructive),
    ...(removable
      ? [
          itemOf<E>(
            {
              id: ResourceItem.remove,
              label: labels.remove,
              decision: removeDecision,
              destructive: true,
              ...(removing.agentConfirm === undefined ? {} : { agentConfirm: removing.agentConfirm }),
            },
            removing.press,
            false,
          ),
        ]
      : []),
  ]
  const open = items.find((item) => item.id === opened && isAllowed(item.decision))
  return {
    count,
    allMatching: view.getSnapshot().selection.kind === SelectionKind.query,
    items,
    opened: open,
    close: () => {
      setOpened(undefined)
    },
    done: (result) => {
      keepFailed(open?.entry === undefined ? undefined : actionOfEntry(open.entry), result)
    },
    failed: (error) => {
      if (open?.entry !== undefined) options.onError?.(errorEventOf<E>(actionOfEntry(open.entry), error))
    },
    on,
    removal: removing.removal,
  }
}
