"use client"

import { ActionTargetKind, appShortcuts, isRefusal, type Nav, type NavItem, type ShortcutDef } from "@eskais/app-sdk"
import { useDataLayer, useLocalized, useNav } from "@eskais/app-sdk/react"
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
import { frameProps, type DialogButtonsProps } from "@/components/ui/dialog-window"
import { ResourceActionButton, runActionNow, runsAtOnce, type AnyAction } from "@/components/ui/resource-actions"
import { useResolveText } from "@/components/ui/resource-kit"
import { ShortcutHint } from "@/components/ui/shortcuts"
import { useAppShortcut } from "@/components/ui/use-app-shortcut"
import { unavailable, type ActionCall } from "@/lib/action-refusal"

const pagePrefix = "nav:page:"
const favoritePrefix = "nav:favorite:"
const recentPrefix = "nav:recent:"
const actionPrefix = "nav:action:"
const shortcutPrefix = "nav:shortcut:"

/** The palette value of a page and of a global action, as `RunCommand` takes them. */
const navCommandValue = {
  page: (id: string) => `${pagePrefix}${id}`,
  action: (id: string) => `${actionPrefix}${id}`,
}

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

const toasted = () => undefined

function PaletteEntry({ prefix, item }: { prefix: string; item: NavItem }) {
  const badge = item.badge
  const label = useResolveText()(item.label)
  return (
    <CommandItem
      value={`${prefix}${item.id}`}
      label={label}
      keywords={[...(item.keywords ?? []), ...(item.shortcut === undefined ? [] : [item.shortcut])]}
    >
      <ItemIcon item={item} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {typeof badge === "string" || typeof badge === "number" ? (
        <span className="text-caption text-muted-foreground">{badge}</span>
      ) : null}
      {item.shortcut === undefined ? null : <ShortcutHint keys={item.shortcut} />}
    </CommandItem>
  )
}

type NavCommandGroupsProps<Route> = {
  nav: Nav<Route>
  actions?: readonly AnyAction[]
  pages?: boolean
}

type CommandGroup = { label: string; entries: ShortcutDef[] }

function commandGroups<Route>(
  nav: Nav<Route>,
  label: (text: ShortcutDef["group"]) => string | undefined,
  fallback: string,
) {
  const shortcuts = nav.shortcuts()
  const groups = new Map<string, CommandGroup>()
  for (const entry of shortcuts.entries) {
    if (entry.palette === false || shortcuts.check(entry.id) !== true) continue
    const own = label(entry.group)
    const name = own === undefined || own === "" ? fallback : own
    const group = groups.get(name) ?? { label: name, entries: [] }
    group.entries.push(entry)
    groups.set(name, group)
  }
  return [...groups.values()]
}

function ShortcutEntry({ entry }: { entry: ShortcutDef }) {
  const label = useResolveText()(entry.label)
  return (
    <CommandItem value={`${shortcutPrefix}${entry.id}`} label={label} keywords={[entry.keys]}>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <ShortcutHint keys={entry.keys} />
    </CommandItem>
  )
}

function NavCommandGroups<Route>({ nav, actions = noActions, pages = true }: NavCommandGroupsProps<Route>) {
  const { labels, i18n } = useDataLayer()
  const text = useResolveText()
  const state = useNav(nav)
  const byId = new Map(state.items.map((item) => [item.id, item]))
  const favorites = state.favorites.flatMap((id) => {
    const item = byId.get(id)
    return item ? [item] : []
  })
  const recents = state.recents.flatMap((id) => {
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
          {actions
            .map((given) => given.in(i18n))
            .map((action) => (
              <CommandItem
                key={action.id}
                value={`${actionPrefix}${action.id}`}
                label={action.label}
                keywords={action.options.shortcut === undefined ? undefined : [action.options.shortcut]}
              >
                <span className="min-w-0 flex-1 truncate">{action.label}</span>
                {action.options.shortcut === undefined ? null : <ShortcutHint keys={action.options.shortcut} />}
              </CommandItem>
            ))}
        </CommandGroup>
      ) : null}
      {commandGroups(nav, (label) => text(label), labels.actions).map((group) => (
        <CommandGroup key={group.label}>
          <CommandGroupLabel>{group.label}</CommandGroupLabel>
          {group.entries.map((entry) => (
            <ShortcutEntry key={entry.id} entry={entry} />
          ))}
        </CommandGroup>
      ))}
    </>
  )
}

function ManifestShortcut<Route>({ nav, entry }: { nav: Nav<Route>; entry: ShortcutDef }) {
  const text = useResolveText()
  const { session } = useDataLayer()
  const group = text(entry.group)
  useAppShortcut(entry.keys, () => nav.shortcuts().run(entry.id, { session }), {
    id: entry.id,
    tracker: appShortcuts,
    description: text(entry.label),
    ...(group === undefined || group === "" ? {} : { group }),
    ...(entry.when ? { when: () => entry.when?.(session) === true } : {}),
  })
  return null
}

/**
 * Runs a palette entry. `call` is the press behind it (`{ event }` from the palette, `{ reason: "shortcut" }`);
 * without one (an agent's `run` on the palette, app code), a page or action that isn't allowed throws with why, and a
 * person's press gets the refusal in a toast.
 */
type RunCommand = (value: string, call?: ActionCall) => boolean

const shortcutCall = { reason: "shortcut" } as const

const clause = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

function ActionShortcut({ action: given, run }: { action: AnyAction; run: RunCommand }) {
  const action = useLocalized(given)
  useAppShortcut(action.options.shortcut, () => run(`${actionPrefix}${action.id}`, shortcutCall), {
    id: action.id,
    tracker: appShortcuts,
    description: action.label,
  })
  return null
}

/**
 * Registers `nav.shortcuts()` and the global actions' shortcuts while mounted: never while typing in a field, and a
 * collision is reported in development. `NavShell` and `NavCommand` mount it.
 */
function NavShortcuts<Route>({
  nav,
  actions = noActions,
  run,
}: {
  nav: Nav<Route>
  actions?: readonly AnyAction[]
  run: RunCommand
}) {
  useNav(nav)
  return (
    <>
      {nav.shortcuts().entries.map((entry) => (
        <ManifestShortcut key={entry.id} nav={nav} entry={entry} />
      ))}
      {actions.map((action) =>
        action.options.shortcut === undefined ? null : <ActionShortcut key={action.id} action={action} run={run} />,
      )}
    </>
  )
}

function useNavCommand<Route>(nav: Nav<Route>, actions: readonly AnyAction[] = []) {
  const { labels, session, i18n, errors } = useDataLayer()
  const client = useQueryClient()
  const [pending, setPending] = useState<AnyAction | null>(null)
  const run: RunCommand = (value, call) => {
    for (const prefix of [pagePrefix, favoritePrefix, recentPrefix]) {
      if (value.startsWith(prefix)) {
        const allowed = nav.navigate(value.slice(prefix.length))
        return isRefusal(allowed) ? unavailable("navigate", `isn't available: ${clause(allowed.reason)}`, call) : true
      }
    }
    if (value.startsWith(shortcutPrefix)) return nav.shortcuts().run(value.slice(shortcutPrefix.length)) === true
    if (!value.startsWith(actionPrefix)) return false
    const action = actions.find((entry) => entry.id === value.slice(actionPrefix.length))
    if (!action) return false
    const target = { kind: ActionTargetKind.none } as const
    const allowed = action.in(i18n).check(target, { session, notAllowed: labels.notAllowed })
    if (isRefusal(allowed)) unavailable(action.id, `isn't available: ${clause(allowed.reason)}`, call)
    if (runsAtOnce(action)) void runActionNow(client, action, target, { labels, session, i18n, errors }).catch(toasted)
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
        onDone={() => {
          setPending(null)
        }}
      />
    )
  return { run, dialogs }
}

type NavCommandProps<Route> = NavCommandGroupsProps<Route> & {
  /** Registers the pages' and actions' shortcuts. Default true; leave it off beside a `NavShell`, which does. */
  shortcuts?: boolean
  trigger: ReactNode
  shortcut?: string
  title?: string
  placeholder?: string
} & DialogButtonsProps

/** A ⌘K palette of its own, for an app without `NavShell`: pages, favourites, recents and global actions. */
function NavCommand<Route>({
  nav,
  actions = noActions,
  trigger,
  shortcut,
  title,
  placeholder,
  shortcuts = true,
  closeButton,
  maximizable,
  dialogLabels,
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
        <CommandDialogContent title={title ?? labels.goTo} {...frameProps({ closeButton, maximizable, dialogLabels })}>
          <Command
            onAction={(value, details) => {
              command.run(value, details)
              controller.close()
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
      {shortcuts ? <NavShortcuts nav={nav} actions={actions} run={command.run} /> : null}
    </>
  )
}

export { NavCommand, NavCommandGroups, navCommandValue, NavShortcuts, useNavCommand }
export type { NavCommandGroupsProps, NavCommandProps, RunCommand }
