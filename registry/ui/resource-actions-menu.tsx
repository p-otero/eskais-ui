"use client"

import { MoreHorizontalIcon } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { actionOf, type ActionEntry } from "@/components/ui/resource-action-entry"
import { ResourceActionMenuItem } from "@/components/ui/resource-action-menu-item"
import { OpenedAction, type OpenedActionProps } from "@/components/ui/resource-opened-action"
import { useMenuOnArrival } from "@/components/ui/use-menu-on-arrival"

const ResourceActionsMenuVariant = { ghost: "ghost", outline: "outline" } as const
type ResourceActionsMenuVariant = (typeof ResourceActionsMenuVariant)[keyof typeof ResourceActionsMenuVariant]

type MenuEntry = {
  id: string
  label: string
  reason: string | undefined
  destructive: boolean
  entry: ActionEntry | undefined
  itemProps: { value: string; disabled: boolean; onSelect: () => Promise<unknown> | undefined }
}

type ResourceActionsMenuProps = {
  /** The trigger's name: "Actions for Ada Lovelace". */
  label: string
  /** From `useRowActions` or `useBulkActions`: the destructive ones go last, after a separator. */
  items: readonly MenuEntry[]
  onOpenChange?: (open: boolean) => void
  /** Open from its first render: it was asked for before it was here. */
  defaultOpen?: boolean
  variant?: ResourceActionsMenuVariant
}

const singleStep = (keys: string | undefined) => (keys === undefined || /\s/u.test(keys.trim()) ? undefined : keys)

function menuItem(entry: MenuEntry) {
  const keys = entry.entry === undefined ? undefined : singleStep(actionOf(entry.entry).options.shortcut)
  return (
    <ResourceActionMenuItem
      key={entry.id}
      {...entry.itemProps}
      shortcut={keys}
      {...(entry.destructive ? { destructive: true } : {})}
      reason={entry.reason}
    >
      {entry.label}
      {keys === undefined ? null : <DropdownMenuShortcut />}
    </ResourceActionMenuItem>
  )
}

/** A "···" menu of a part's items: what can't run is off with why, and the destructive ones come last. */
function ResourceActionsMenu({
  label,
  items,
  onOpenChange,
  defaultOpen = false,
  variant = "ghost",
}: ResourceActionsMenuProps) {
  const controller = useMenuOnArrival(defaultOpen)
  const safe = items.filter((item) => !item.destructive)
  const destructive = items.filter((item) => item.destructive)
  return (
    <DropdownMenu controller={controller} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger variant={variant} size="icon" aria-label={label}>
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {safe.map(menuItem)}
        {safe.length > 0 && destructive.length > 0 ? <DropdownMenuSeparator /> : null}
        {destructive.map(menuItem)}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export { OpenedAction, ResourceActionsMenu, ResourceActionsMenuVariant }
export type { OpenedActionProps, ResourceActionsMenuProps }
