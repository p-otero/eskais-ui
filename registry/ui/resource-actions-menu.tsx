"use client"

import { refusalReason, type ActionTarget } from "@eskais/app-sdk"
import { useDataLayer } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { MoreHorizontalIcon } from "lucide-react"
import { useState, type ReactNode } from "react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { actionOf, formOf, type ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionMenuItem } from "@/components/ui/resource-action-menu-item"
import { ResourceActionButton, runActionNow, runsAtOnce } from "@/components/ui/resource-actions"
import { targetRow } from "@/components/ui/resource-kit"

type ResourceActionsMenuProps = {
  /** The trigger's name: "Actions for Ada Lovelace". */
  label: string
  /** Each an action, or `{ action, fields, form }` to open its input form with those fields. */
  actions: readonly ActionEntry[]
  target: ActionTarget<unknown>
  /** Items before the actions, like Open and Edit. */
  before?: ReactNode
  /** Items after the actions and before the destructive ones, like View history. */
  after?: ReactNode
  /** Delete, last: it opens the caller's confirmation. */
  onRemove?: (() => void) | undefined
  /** Delete's words, like the resource's own; the catalog's `remove` by default. */
  removeLabel?: string
  onDone?: (result: unknown) => void
  onOpenChange?: (open: boolean) => void
  variant?: "ghost" | "outline"
}

const singleStep = (keys: string | undefined) => (keys === undefined || /\s/u.test(keys.trim()) ? undefined : keys)

/**
 * A "···" menu of actions on one target: the destructive ones last, after a separator, and what can't run off with
 * why. One that confirms or takes input opens its dialog once the menu closes.
 */
function ResourceActionsMenu({
  label,
  actions,
  target,
  before,
  after,
  onRemove,
  removeLabel,
  onDone,
  onOpenChange,
  variant = "ghost",
}: ResourceActionsMenuProps) {
  const layer = useDataLayer()
  const { labels, session, locale } = layer
  const client = useQueryClient()
  const [running, setRunning] = useState<ActionEntry | null>(null)
  const shown = actions
    .map((entry) => ({ entry, action: actionOf(entry).in(locale) }))
    .filter(({ action }) => action.visibleFor(target, { session }))
  const safe = shown.filter(({ action }) => !action.destructive)
  const destructive = shown.filter(({ action }) => action.destructive)
  const item = ({ entry, action }: (typeof shown)[number]) => {
    const keys = singleStep(action.options.shortcut)
    return (
      <ResourceActionMenuItem
        key={action.id}
        value={action.id}
        {...(runsAtOnce(action)
          ? { run: () => runActionNow(client, action, target, layer, onDone) }
          : {
              onSelect: () => {
                setRunning(entry)
              },
            })}
        shortcut={keys}
        {...(action.destructive ? { destructive: true } : {})}
        reason={refusalReason(action.check(target, { session, notAllowed: labels.notAllowed }))}
      >
        {action.labelFor(targetRow(target))}
        {keys === undefined ? null : <DropdownMenuShortcut />}
      </ResourceActionMenuItem>
    )
  }
  const hasSafe = safe.length > 0 || Boolean(before) || Boolean(after)
  const hasDestructive = destructive.length > 0 || onRemove !== undefined
  return (
    <>
      <DropdownMenu onOpenChange={onOpenChange}>
        <DropdownMenuTrigger variant={variant} size="icon" aria-label={label}>
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {before}
          {safe.map(item)}
          {after}
          {hasSafe && hasDestructive ? <DropdownMenuSeparator /> : null}
          {destructive.map(item)}
          {onRemove ? (
            <DropdownMenuItem value="$remove" destructive onSelect={onRemove}>
              {removeLabel ?? labels.remove}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {running ? (
        <ResourceActionButton
          action={actionOf(running)}
          target={target}
          {...formOf(running)}
          hideTrigger
          open
          onOpenChange={(open) => {
            if (!open) setRunning(null)
          }}
          onDone={(result) => {
            setRunning(null)
            onDone?.(result)
          }}
        />
      ) : null}
    </>
  )
}

export { ResourceActionsMenu }
export type { ResourceActionsMenuProps }
