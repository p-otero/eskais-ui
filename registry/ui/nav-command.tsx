"use client"

import { ActionTargetKind, type Nav, type NavItem } from "@eskais/app-sdk"
import { useDataLayer, useNav } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { useState, type ComponentType, type ReactNode } from "react"

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
} from "@/components/ui/command"
import {
  CommandDialog,
  CommandDialogContent,
  CommandDialogShortcut,
  CommandDialogTrigger,
  createCommandDialogController,
} from "@/components/ui/command-dialog"
import { ResourceActionButton, runActionNow, runsAtOnce, type AnyAction } from "@/components/ui/resource-actions"

const pagePrefix = "nav:page:"
const favoritePrefix = "nav:favorite:"
const recentPrefix = "nav:recent:"
const actionPrefix = "nav:action:"

function isIcon(value: unknown): value is ComponentType<{ className?: string }> {
  return typeof value === "function" || (typeof value === "object" && value !== null && "$$typeof" in value)
}

function ItemIcon({ item }: { item: NavItem }) {
  const Icon = isIcon(item.icon) ? item.icon : undefined
  return Icon ? (
    <CommandItemIcon>
      <Icon />
    </CommandItemIcon>
  ) : null
}

const noActions: readonly AnyAction[] = []

function PaletteEntry({ prefix, item }: { prefix: string; item: NavItem }) {
  const badge = item.badge
  return (
    <CommandItem
      value={`${prefix}${item.id}`}
      label={item.label}
      keywords={[...(item.keywords ?? []), ...(item.shortcut === undefined ? [] : [item.shortcut])]}
    >
      <ItemIcon item={item} />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {typeof badge === "string" || typeof badge === "number" ? (
        <span className="text-caption text-muted-foreground">{badge}</span>
      ) : null}
    </CommandItem>
  )
}

type NavCommandGroupsProps<Route> = {
  nav: Nav<Route>
  /** Global actions, run from the palette. */
  actions?: readonly AnyAction[]
  /** Leaves out the pages group, when the palette already lists them (Shell's Go to). */
  pages?: boolean
}

/** The palette's groups from the manifest: favourites, recent pages, every page and the global actions. */
function NavCommandGroups<Route>({ nav, actions = noActions, pages = true }: NavCommandGroupsProps<Route>) {
  const { labels } = useDataLayer()
  const state = useNav(nav)
  const byId = new Map(state.items.map((item) => [item.id, item]))
  const favorites = state.snapshot.favorites.flatMap((id) => {
    const item = byId.get(id)
    return item ? [item] : []
  })
  const recents = state.snapshot.recents.flatMap((id) => {
    const item = byId.get(id)
    return item && id !== state.current?.id ? [item] : []
  })
  return (
    <>
      {favorites.length > 0 ? (
        <CommandGroup>
          <CommandGroupLabel>{labels.favorites}</CommandGroupLabel>
          {favorites.map((item) => (
            <PaletteEntry key={item.id} prefix={favoritePrefix} item={item} />
          ))}
        </CommandGroup>
      ) : null}
      {recents.length > 0 ? (
        <CommandGroup>
          <CommandGroupLabel>{labels.recents}</CommandGroupLabel>
          {recents.map((item) => (
            <PaletteEntry key={item.id} prefix={recentPrefix} item={item} />
          ))}
        </CommandGroup>
      ) : null}
      {pages ? (
        <CommandGroup>
          <CommandGroupLabel>{labels.goTo}</CommandGroupLabel>
          {state.items.map((item) => (
            <PaletteEntry key={item.id} prefix={pagePrefix} item={item} />
          ))}
        </CommandGroup>
      ) : null}
      {actions.length > 0 ? (
        <CommandGroup>
          <CommandGroupLabel>{labels.actions}</CommandGroupLabel>
          {actions.map((action) => (
            <CommandItem key={action.id} value={`${actionPrefix}${action.id}`} label={action.label}>
              <span className="min-w-0 flex-1 truncate">{action.label}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      ) : null}
    </>
  )
}

/**
 * What a palette value does: go to a page, or run a global action (one that confirms or asks for input opens its
 * dialog). Returns whether it was one of the manifest's.
 */
function useNavCommand<Route>(nav: Nav<Route>, actions: readonly AnyAction[] = []) {
  const { labels, session } = useDataLayer()
  const client = useQueryClient()
  const [pending, setPending] = useState<AnyAction | null>(null)
  const run = (value: string) => {
    for (const prefix of [pagePrefix, favoritePrefix, recentPrefix]) {
      if (value.startsWith(prefix)) {
        nav.navigate(value.slice(prefix.length))
        return true
      }
    }
    if (!value.startsWith(actionPrefix)) return false
    const action = actions.find((entry) => entry.id === value.slice(actionPrefix.length))
    if (!action) return false
    const target = { kind: ActionTargetKind.none } as const
    if (runsAtOnce(action)) void runActionNow(client, action, target, { labels, session }).catch(() => undefined)
    else setPending(action)
    return true
  }
  const dialogs: ReactNode =
    pending === null ? null : (
      <ResourceActionButton
        action={pending}
        target={{ kind: ActionTargetKind.none }}
        hideTrigger
        open
        onOpenChange={(open) => {
          if (!open) setPending(null)
        }}
        onDone={() => setPending(null)}
      />
    )
  return { run, dialogs }
}

type NavCommandProps<Route> = NavCommandGroupsProps<Route> & {
  /** The trigger's content; a search button by default needs one in the page's language. */
  trigger: ReactNode
  /** Opens it from anywhere: `"mod+k"`. */
  shortcut?: string
  title?: string
  placeholder?: string
}

/** A ⌘K palette of its own, for an app without `NavShell`: pages, favourites, recents and global actions. */
function NavCommand<Route>({
  nav,
  actions = noActions,
  trigger,
  shortcut,
  title,
  placeholder,
}: NavCommandProps<Route>) {
  const { labels } = useDataLayer()
  const [controller] = useState(createCommandDialogController)
  const command = useNavCommand(nav, actions)
  return (
    <>
      <CommandDialog controller={controller}>
        <CommandDialogTrigger shortcut={shortcut}>
          {trigger}
          {shortcut === undefined ? null : <CommandDialogShortcut />}
        </CommandDialogTrigger>
        <CommandDialogContent title={title ?? labels.goTo}>
          <Command
            onAction={(value) => {
              controller.close()
              command.run(String(value))
            }}
          >
            <CommandInput aria-label={labels.search(labels.pages)} placeholder={placeholder} />
            <CommandEmpty>{labels.empty(labels.pages)}</CommandEmpty>
            <CommandList>
              <NavCommandGroups nav={nav} actions={actions} />
            </CommandList>
          </Command>
        </CommandDialogContent>
      </CommandDialog>
      {command.dialogs}
    </>
  )
}

export { NavCommand, NavCommandGroups, useNavCommand }
export type { NavCommandGroupsProps, NavCommandProps }
