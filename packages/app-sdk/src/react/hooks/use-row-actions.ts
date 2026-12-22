"use client"

import { useQueryClient } from "@tanstack/react-query"

import { TargetKind, ResourceAction } from "../../core/constants.ts"
import { allowedDecision } from "../../core/decision.ts"
import type { Resource } from "../../resource/resource-types.ts"
import { actionOfEntry, entryItems, itemOf, ResourceItem, type ActionItem, type EntryContext } from "../action-items.ts"
import {
  doneOf,
  errorEventOf,
  type ActionDone,
  type ActionEntryLike,
  type ActionErrorEvent,
} from "../../action/action-done.ts"
import type { AppError } from "../../errors/define-errors.ts"
import type { ActionOverrides } from "../action-notice.ts"
import type { Notify } from "../notice.ts"
import { removalOf, type RemovalConfirm } from "../removal.ts"
import { useResourceLayer } from "../data-layer.tsx"
import { usePressState } from "./use-press-state.ts"
import { useResourceMutations } from "./use-resource.ts"
import { historyLabelsOf } from "../../i18n/history-messages.ts"

/** Where open and edit go, history, how a notice shows, and what the screen changes of its actions' behaviour. */
export type RowActionsOptions<T = never, E extends ActionEntryLike = never> = ActionOverrides & {
  /** Lists Open, which calls it. */
  onOpen?: ((row: T) => void) | undefined
  /** Lists Edit, which calls it. */
  onEdit?: ((row: T) => void) | undefined
  /** Lists "View history" for a resource with `audit.history`. Default true. */
  history?: boolean | undefined
  /** Lists Delete, when the service can and `can` doesn't answer `Hidden`. Default true. */
  remove?: boolean | undefined
  /** Shows a run's notice: the app's toast. */
  notify?: Notify | undefined
  /** After one of `actions` succeeded: which one with its result, which `is(action)` narrows. */
  onSuccess?: ((done: ActionDone<E>) => void) | undefined
  /** After one of `actions` failed: which one, with the error. */
  onError?: ((failed: ActionErrorEvent<E>) => void) | undefined
  /** After the row is removed, from the confirmation or at once. */
  onRemoved?: (() => void) | undefined
}

export type RowActions<E extends ActionEntryLike> = {
  /** The menu's name: "Actions for Ada Lovelace". */
  label: string
  /** Open, edit, the app's actions, history, the destructive ones and remove, in that order. */
  items: ActionItem<E>[]
  /** The resource's own items, when listed: the same objects as in `items`. */
  open: ActionItem<E> | undefined
  edit: ActionItem<E> | undefined
  history: ActionItem<E> | undefined
  remove: ActionItem<E> | undefined
  /** The item whose dialog is open: an app action that confirms or takes input, history or remove. */
  opened: ActionItem<E> | undefined
  close: () => void
  /** What the opened action's dialog calls with its result. */
  done: (result: unknown) => void
  /** What the opened action's dialog calls with its error. */
  failed: (error: AppError) => void
  removal: RemovalConfirm
}

const noEntries: readonly never[] = []

/**
 * A row's items: what the row can't do now is off with why, and what doesn't apply (an edit the service can't make,
 * history a resource doesn't keep) isn't listed. An app action that runs at once runs with its notice and Undo; one
 * that confirms or takes input becomes `opened`, for the part's dialog.
 */
export function useRowActions<T, Id, F, E extends ActionEntryLike = never>(
  given: Resource<T, Id, F>,
  row: T,
  actions: readonly E[] = noEntries,
  overrides: RowActionsOptions<T, E> = {},
): RowActions<E> {
  const layer = useResourceLayer(given)
  const { labels, session, resource } = layer
  const client = useQueryClient()
  const mutations = useResourceMutations(resource)
  const state = usePressState()
  const title = resource.title(row)
  const target = { kind: TargetKind.row, row } as const
  const offers = (action: ResourceAction) => resource.visibleFor(action, row, { session })
  const decide = (action: ResourceAction) => resource.check(action, row, { session, notAllowed: labels.notAllowed })
  const context: EntryContext = {
    client,
    layer,
    notify: overrides.notify,
    pending: state.pending,
    setPending: state.setPending,
    open: state.setOpened,
    onSuccess: (action, result) => overrides.onSuccess?.(doneOf<E>(action, result)),
    onError: (failed) => overrides.onError?.(errorEventOf<E>(failed.action, failed.error)),
    overrides,
  }
  const own = entryItems(actions, target, context)
  const opening = (id: string) => () => {
    state.setOpened(id)
    return undefined
  }
  const calling = (call: ((row: T) => void) | undefined) => () => {
    call?.(row)
    return undefined
  }
  const removing = removalOf({
    open: state.opened === ResourceItem.remove,
    setOpen: (open) => {
      state.setOpened(open ? ResourceItem.remove : undefined)
    },
    words: {
      title: labels.confirmRemove(title),
      description: labels.confirmRemoveDescription,
      confirmLabel: labels.confirmRemoveButton ?? labels.remove,
      cancelLabel: labels.cancel,
    },
    agentConfirm: labels.removeAgentConfirm(title),
    overrides,
    remove: async () => {
      await mutations.remove({ kind: TargetKind.ids, ids: [resource.idOf(row)] })
      overrides.onRemoved?.()
    },
    removed: resource.removedText(row) ?? labels.removedOne(title),
    notify: overrides.notify,
  })
  const items: ActionItem<E>[] = [
    ...(overrides.onOpen
      ? [
          itemOf<E>(
            { id: ResourceItem.open, label: labels.open, decision: allowedDecision() },
            calling(overrides.onOpen),
            false,
          ),
        ]
      : []),
    ...(overrides.onEdit && offers(ResourceAction.update)
      ? [
          itemOf<E>(
            { id: ResourceItem.edit, label: labels.edit, decision: decide(ResourceAction.update) },
            calling(overrides.onEdit),
            false,
          ),
        ]
      : []),
    ...own.filter((item) => !item.destructive),
    ...(overrides.history !== false && offers(ResourceAction.history)
      ? [
          itemOf<E>(
            {
              id: ResourceItem.history,
              label: historyLabelsOf(layer.locale, resource.gender, resource.key).view,
              decision: decide(ResourceAction.history),
            },
            opening(ResourceItem.history),
            false,
          ),
        ]
      : []),
    ...own.filter((item) => item.destructive),
    ...(overrides.remove !== false && offers(ResourceAction.remove)
      ? [
          itemOf<E>(
            {
              id: ResourceItem.remove,
              label: labels.remove,
              decision: decide(ResourceAction.remove),
              destructive: true,
              ...(removing.agentConfirm === undefined ? {} : { agentConfirm: removing.agentConfirm }),
            },
            removing.press,
            false,
          ),
        ]
      : []),
  ]
  const close = () => {
    state.setOpened(undefined)
  }
  const find = (id: ResourceItem) => items.find((item) => item.id === id)
  const opened = items.find((item) => item.id === state.opened)
  return {
    label: labels.rowActions(title),
    items,
    open: find(ResourceItem.open),
    edit: find(ResourceItem.edit),
    history: find(ResourceItem.history),
    remove: find(ResourceItem.remove),
    opened,
    close,
    done: (result) => {
      if (opened?.entry !== undefined) overrides.onSuccess?.(doneOf<E>(actionOfEntry(opened.entry), result))
    },
    failed: (error) => {
      if (opened?.entry !== undefined) overrides.onError?.(errorEventOf<E>(actionOfEntry(opened.entry), error))
    },
    removal: removing.removal,
  }
}
