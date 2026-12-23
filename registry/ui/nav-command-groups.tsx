"use client"

import { TargetKind, DecisionKind, type Decision, type Nav, type NavItem, type ShortcutDef } from "@eskais/app-sdk"
import { checkAction, PaletteEntryKind, paletteValue } from "@eskais/app-sdk/blocks"
import { dataLabelsOf } from "@eskais/app-sdk"
import { type Command, type SearchResults } from "@eskais/app-sdk/features"
import { useDataLayer, useLabels, useLocalized, useNav } from "@eskais/app-sdk/react"

import { CommandGroup, CommandGroupLabel, CommandItem, CommandItemIcon } from "@/components/ui/command"
import { favoritePrefix, recentPrefix } from "@/components/ui/nav-palette-value"
import type { AnyAction } from "@/components/ui/resource-actions"
import { isIcon, useResolveText } from "@/components/ui/resource-kit"
import { ShortcutHint } from "@/components/ui/shortcuts"

function decisionReason(decision: Decision): string | undefined {
  return decision.kind === DecisionKind.allowed ? undefined : decision.reason
}

const noActions: readonly AnyAction[] = []
const noCommands: readonly Command[] = []

function Icon({ icon: Shown }: { icon: unknown }) {
  return isIcon(Shown) ? (
    <CommandItemIcon>
      <Shown />
    </CommandItemIcon>
  ) : null
}

function Aside({ children }: { children: string | undefined }) {
  return children === undefined ? null : (
    <span className="max-w-1/2 shrink-0 truncate text-caption text-muted-foreground">{children}</span>
  )
}

function Keys({ keys }: { keys: string | undefined }) {
  return keys === undefined ? null : <ShortcutHint keys={keys} />
}

const keywordsOf = (words: readonly string[] | undefined, keys: string | undefined) => [
  ...(words ?? []),
  ...(keys === undefined ? [] : [keys]),
]

function PageEntry({ value, item }: { value: string; item: NavItem }) {
  const badge = item.badge
  const label = useResolveText()(item.label)
  return (
    <CommandItem value={value} label={label} keywords={keywordsOf(item.keywords, item.shortcut)}>
      <Icon icon={item.icon} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <Aside>{typeof badge === "string" || typeof badge === "number" ? String(badge) : undefined}</Aside>
      <Keys keys={item.shortcut} />
    </CommandItem>
  )
}

function PageGroup({ label, items, valueOf }: { label: string; items: NavItem[]; valueOf: (id: string) => string }) {
  return items.length === 0 ? null : (
    <CommandGroup>
      <CommandGroupLabel>{label}</CommandGroupLabel>
      {items.map((item) => (
        <PageEntry key={item.id} value={valueOf(item.id)} item={item} />
      ))}
    </CommandGroup>
  )
}

function ActionEntry({ action: given }: { action: AnyAction }) {
  const action = useLocalized(given)
  const { session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const reason = decisionReason(
    checkAction(action, { kind: TargetKind.none }, { session, notAllowed: labels.notAllowed }),
  )
  return (
    <CommandItem
      value={paletteValue(PaletteEntryKind.action, action.id)}
      label={action.label}
      keywords={keywordsOf(undefined, action.options.shortcut)}
      disabled={reason !== undefined}
    >
      <Icon icon={action.options.icon} />
      <span className="min-w-0 flex-1 truncate">{action.label}</span>
      <Aside>{reason}</Aside>
      <Keys keys={action.options.shortcut} />
    </CommandItem>
  )
}

function CommandEntry({ command }: { command: Command }) {
  const { session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const { icon, shortcut } = command.options
  const { keywords } = command.palette
  const reason = decisionReason(
    checkAction(command, { kind: TargetKind.none }, { session, notAllowed: labels.notAllowed }),
  )
  return (
    <CommandItem
      value={paletteValue(PaletteEntryKind.command, command.id)}
      label={command.label}
      keywords={keywordsOf(keywords, shortcut)}
      disabled={reason !== undefined}
    >
      <Icon icon={icon} />
      <span className="min-w-0 flex-1 truncate">{command.label}</span>
      <Aside>{reason}</Aside>
      <Keys keys={shortcut} />
    </CommandItem>
  )
}

function ShortcutEntry({ entry }: { entry: ShortcutDef }) {
  const label = useResolveText()(entry.label)
  return (
    <CommandItem value={paletteValue(PaletteEntryKind.shortcut, entry.id)} label={label} keywords={[entry.keys]}>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <Keys keys={entry.keys} />
    </CommandItem>
  )
}

function grouped<Entry>(entries: readonly Entry[], nameOf: (entry: Entry) => string): [string, Entry[]][] {
  const groups = new Map<string, Entry[]>()
  for (const entry of entries) {
    const name = nameOf(entry)
    const group = groups.get(name)
    if (group) group.push(entry)
    else groups.set(name, [entry])
  }
  return [...groups]
}

function shortcutsOf<Route>(nav: Nav<Route>, session: ReturnType<typeof useDataLayer>["session"]) {
  const shortcuts = nav.shortcuts()
  return shortcuts.entries.filter(
    (entry) => entry.palette !== false && shortcuts.check(entry.id, { session }).kind === DecisionKind.allowed,
  )
}

type NavCommandGroupsProps<Route> = {
  nav: Nav<Route>
  /** Global actions (`defineAction` with no target): off, with why, when the session can't run them. */
  actions?: readonly AnyAction[]
  /** `defineCommand`s by `group`: off, with why, when `can` refuses, and not there when `visible` is false. */
  commands?: readonly Command[]
  /** What `useSearch` found for `query`: each record under its resource. */
  results?: SearchResults | undefined
  query?: string
  /** Every page. Default true; `false` in a palette that lists them already, as Shell's does. */
  pages?: boolean
}

/** The manifest's groups for a palette of your own: favourites, recents, pages, actions, commands and records. */
function NavCommandGroups<Route>({
  nav,
  actions = noActions,
  commands = noCommands,
  results,
  query = "",
  pages = true,
}: NavCommandGroupsProps<Route>) {
  const { locale, session } = useDataLayer()
  const labels = useLabels(dataLabelsOf)
  const text = useResolveText()
  const state = useNav(nav)
  const byId = new Map(state.items.map((item) => [item.id, item]))
  const pick = (ids: readonly string[]) => ids.flatMap((id) => byId.get(id) ?? [])
  const shownActions = actions.filter((action) => action.visibleFor({ kind: TargetKind.none }, { session }))
  const shownCommands = commands
    .filter((command) => command.visibleFor({ kind: TargetKind.none }, { session }))
    .map((command) => command.in(locale))
  const shortcutGroup = (entry: ShortcutDef) => {
    const name = text(entry.group)
    return name === undefined || name === "" ? labels.actions : name
  }
  return (
    <>
      <PageGroup label={labels.favorites} items={pick(state.favorites)} valueOf={(id) => `${favoritePrefix}${id}`} />
      <PageGroup
        label={labels.recents}
        items={pick(state.recents).filter((item) => item.id !== state.current?.id)}
        valueOf={(id) => `${recentPrefix}${id}`}
      />
      {pages ? (
        <PageGroup
          label={labels.goTo}
          items={[...state.items]}
          valueOf={(id) => paletteValue(PaletteEntryKind.page, id)}
        />
      ) : null}
      {shownActions.length > 0 ? (
        <CommandGroup>
          <CommandGroupLabel>{labels.actions}</CommandGroupLabel>
          {shownActions.map((action) => (
            <ActionEntry key={action.id} action={action} />
          ))}
        </CommandGroup>
      ) : null}
      {grouped(shownCommands, (command) => command.group).map(([name, entries]) => (
        <CommandGroup key={name}>
          <CommandGroupLabel>{name}</CommandGroupLabel>
          {entries.map((command) => (
            <CommandEntry key={command.id} command={command} />
          ))}
        </CommandGroup>
      ))}
      {grouped(shortcutsOf(nav, session), shortcutGroup).map(([name, entries]) => (
        <CommandGroup key={name}>
          <CommandGroupLabel>{name}</CommandGroupLabel>
          {entries.map((entry) => (
            <ShortcutEntry key={entry.id} entry={entry} />
          ))}
        </CommandGroup>
      ))}
      {results?.groups.map((group) => (
        <CommandGroup key={group.resource}>
          <CommandGroupLabel>{group.label}</CommandGroupLabel>
          {group.hits.map((hit) => (
            <CommandItem
              key={hit.key}
              value={paletteValue(PaletteEntryKind.record, hit.key)}
              label={hit.title}
              keywords={[results.text, query]}
            >
              <span className="min-w-0 flex-1 truncate">{hit.title}</span>
              <Aside>{hit.description}</Aside>
            </CommandItem>
          ))}
        </CommandGroup>
      ))}
    </>
  )
}

export { NavCommandGroups }
export type { NavCommandGroupsProps }
