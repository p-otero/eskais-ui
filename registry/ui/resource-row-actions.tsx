"use client"

import { dataLabelsOf, FormStage, type Resource } from "@eskais/app-sdk"
import { useLabels, useRowActions } from "@eskais/app-sdk/react"
import { type ActionOverrides } from "@eskais/app-sdk/blocks/react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { LazyRetry } from "@/components/ui/lazy-retry"
import { ResourceActionAgent } from "@/components/ui/resource-action-agent"
import type { ActionEntry } from "@/components/ui/resource-action-entry"
import { showNotice } from "@/components/ui/resource-notice"
import { LazyResourceActionsMenu } from "@/components/ui/resource-actions-menu-lazy"
import { preloadForm } from "@/components/ui/resource-form-lazy"
import type { RowDialogsProps } from "@/components/ui/resource-row-menu"
import { LazyStatus, LoadStart, lazyModule, useLazyModules, type LazyModule } from "@/components/ui/use-lazy-module"

const noActions: readonly ActionEntry[] = []

// Perf: a row draws its "···" button; the menu and the dialogs its items open load together once the page is idle, or
// when a person points at, focuses or presses one.
const menuPart = lazyModule(() => import("@/components/ui/resource-row-menu"), { start: LoadStart.idle })
const menuParts = [menuPart]
const noParts: readonly LazyModule<unknown>[] = []

const loadHistory = () => {
  menuPart.load().then(
    (part) => part.loadHistory(),
    () => {},
  )
}

type ResourceRowActionsProps<T, Id, F> = {
  resource: Resource<T, Id, F>
  row: T
  /** Each an action, or `{ action, fields, form }` to open its input form with those fields. */
  actions?: readonly ActionEntry[]
  /** "Open", for rows a press doesn't open. */
  onOpen?: (row: T) => void
  onEdit?: (row: T) => void
  /** Buttons in the row, in a group named "Actions for <title>", instead of a menu. */
  inline?: boolean
  /** "View history" for a resource with `audit.history`. Default true. */
  history?: boolean
  /** Delete, behind its confirmation. Default true. */
  remove?: boolean
} & ActionOverrides

// Perf: a table has a menu per row, so its dialogs mount only once the row asks for one.
function RowDialogs<T>(props: RowDialogsProps<T>) {
  const labels = useLabels(dataLabelsOf)
  const isAsked = props.menu.removal.open || props.menu.opened !== undefined
  const [wasAsked, setWasAsked] = useState(isAsked)
  if (isAsked && !wasAsked) setWasAsked(true)
  const status = useLazyModules(wasAsked ? menuParts : noParts)
  if (!wasAsked || status === LazyStatus.loading) return null
  const part = status === LazyStatus.ready ? menuPart.loaded() : undefined
  return part === undefined ? <LazyRetry modules={menuParts} labels={labels} /> : <part.RowDialogs {...props} />
}

/**
 * A row's menu, named "Actions for <title>": open, edit, the actions for a row, history and delete behind a
 * destructive confirmation. What the row can't do now is off with why, and one with nothing to offer draws nothing.
 * `inline` shows them as buttons in the row.
 */
function ResourceRowActions<T, Id, F>({
  resource,
  row,
  actions = noActions,
  onOpen,
  onEdit,
  inline = false,
  history = true,
  remove = true,
  ...overrides
}: ResourceRowActionsProps<T, Id, F>) {
  const menu = useRowActions(resource, row, actions, {
    ...overrides,
    onOpen,
    onEdit,
    history,
    remove,
    notify: showNotice,
  })
  if (menu.items.length === 0) return null
  const dialogs = <RowDialogs resource={resource} row={row} menu={menu} overrides={overrides} />
  if (inline)
    return (
      <fieldset
        aria-label={menu.label}
        data-slot="resource-row-buttons"
        className="m-0 flex min-w-0 flex-wrap items-center justify-end gap-inline border-0 p-0"
      >
        {menu.items
          .filter((item) => item !== menu.open)
          .map((item) => (
            <Button
              key={item.id}
              variant="outline"
              size="sm"
              {...item.props}
              {...(item === menu.history
                ? { onPointerEnter: loadHistory }
                : item === menu.edit
                  ? preloadForm(resource, FormStage.edit)
                  : {})}
            >
              {item.label}
            </Button>
          ))}
        {dialogs}
      </fieldset>
    )
  return (
    <>
      <LazyResourceActionsMenu
        module={menuPart}
        label={menu.label}
        items={menu.items}
        onOpenChange={(open) => {
          if (open && menu.history !== undefined) loadHistory()
          if (open && menu.edit !== undefined) preloadForm(resource, FormStage.edit).onFocus()
        }}
      />
      {dialogs}
    </>
  )
}

export { ResourceActionAgent, ResourceRowActions }
export type { ResourceRowActionsProps }
