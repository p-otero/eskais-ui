"use client"

import { useQueryClient } from "@tanstack/react-query"

import { ActionScope, TargetKind, ResourceAction } from "../../core/constants.ts"
import type { Resource } from "../../resource/resource-types.ts"
import { actionOfEntry, entryItems, itemOf, ResourceItem, type ActionItem } from "../action-items.ts"
import { doneOf, errorEventOf, type ActionEntryLike } from "../../action/action-done.ts"
import type { AppError } from "../../errors/define-errors.ts"
import { useResourceLayer } from "../data-layer.tsx"
import { usePressState } from "./use-press-state.ts"
import type { ActionOverrides } from "../action-notice.ts"
import type { RowActionsOptions } from "./use-row-actions.ts"

export type ToolbarActionsOptions<E extends ActionEntryLike = never> = ActionOverrides &
  Pick<RowActionsOptions<never, E>, "notify" | "onSuccess" | "onError"> & {
    /** Lists Create, which calls it. */
    onCreate?: (() => void) | undefined
  }

export type ToolbarActions<E extends ActionEntryLike> = {
  /** Create, then the app's global actions. */
  items: ActionItem<E>[]
  /** Create, when listed. */
  create: ActionItem<E> | undefined
  /** The app's global actions. */
  actions: ActionItem<E>[]
  /** The app's action whose dialog is open. */
  opened: ActionItem<E> | undefined
  close: () => void
  /** What the opened action's dialog calls with its result. */
  done: (result: unknown) => void
  /** What the opened action's dialog calls with its error. */
  failed: (error: AppError) => void
}

const noEntries: readonly never[] = []
const noTarget = { kind: TargetKind.none } as const

/** A resource's page items: Create, off with why when the session can't, and the app's global actions. */
export function useToolbarActions<T, Id, F, E extends ActionEntryLike = never>(
  given: Resource<T, Id, F>,
  actions: readonly E[] = noEntries,
  options: ToolbarActionsOptions<E> = {},
): ToolbarActions<E> {
  const layer = useResourceLayer(given)
  const { labels, session, resource } = layer
  const client = useQueryClient()
  const { opened, setOpened, pending, setPending } = usePressState()
  const global = actions.filter((entry) => actionOfEntry(entry).scope === ActionScope.global)
  const own = entryItems(global, noTarget, {
    client,
    layer,
    notify: options.notify,
    pending,
    setPending,
    open: setOpened,
    onSuccess: (action, result) => options.onSuccess?.(doneOf<E>(action, result)),
    onError: (failed) => options.onError?.(errorEventOf<E>(failed.action, failed.error)),
    overrides: options,
  })
  const { onCreate } = options
  const creates = onCreate !== undefined && resource.visibleFor(ResourceAction.create, undefined, { session })
  const items: ActionItem<E>[] = [
    ...(creates
      ? [
          itemOf<E>(
            {
              id: ResourceItem.create,
              label: resource.createLabel ?? labels.create(resource.label(1)),
              decision: resource.check(ResourceAction.create, undefined, { session, notAllowed: labels.notAllowed }),
            },
            () => {
              onCreate()
              return undefined
            },
            false,
          ),
        ]
      : []),
    ...own,
  ]
  const open = items.find((item) => item.id === opened)
  return {
    items,
    create: items.find((item) => item.id === ResourceItem.create),
    actions: own,
    opened: open,
    close: () => {
      setOpened(undefined)
    },
    done: (result) => {
      if (open?.entry !== undefined) options.onSuccess?.(doneOf<E>(actionOfEntry(open.entry), result))
    },
    failed: (error) => {
      if (open?.entry !== undefined) options.onError?.(errorEventOf<E>(actionOfEntry(open.entry), error))
    },
  }
}
