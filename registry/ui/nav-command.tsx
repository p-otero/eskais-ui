"use client"

import {
  ActionTargetKind,
  AppActionRefusedError,
  appShortcuts,
  createPalette,
  defineSearch,
  isCommand,
  PaletteEntryKind,
  paletteValue,
  type Command as AppCommand,
  type Nav,
  type PaletteEntry,
  type PaletteTarget,
  type Search,
  type SearchHit,
  type Session,
  type ShortcutDef,
} from "@eskais/app-sdk"
import { useAgentSession, useDataLayer, useLocalized, useNav, useSearch } from "@eskais/app-sdk/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useRef, useState, type ReactNode } from "react"

import { Command, CommandEmpty, CommandInput, CommandList, CommandStatus } from "@/components/ui/command"
import {
  CommandDialog,
  CommandDialogContent,
  CommandDialogShortcut,
  CommandDialogTrigger,
  createCommandDialogController,
} from "@/components/ui/command-dialog"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { frameProps, type DialogButtonsProps } from "@/components/ui/dialog-window"
import { NavCommandGroups, paletteValueOf, type NavCommandGroupsProps } from "@/components/ui/nav-command-groups"
import { navCommand, navCommandConfirm, type NavCommandHandle } from "@/components/ui/nav-command-primitive"
import { ResourceActionButton, runActionNow, runsAtOnce, type AnyAction } from "@/components/ui/resource-actions"
import { useResolveText } from "@/components/ui/resource-kit"
import { toast } from "@/components/ui/toast"
import { useAppShortcut } from "@/components/ui/use-app-shortcut"
import { unavailableBecause, type ActionCall } from "@/lib/action-refusal"

const { Root: PaletteAgent } = createParts(navCommand, { root: "span" })
const { Root: ConfirmAgent } = createParts(navCommandConfirm, { root: "span" })

/** The palette value of a page, a global action, a command and a record found, as `RunCommand` takes them. */
const navCommandValue = {
  page: (id: string) => paletteValue(PaletteEntryKind.page, id),
  action: (id: string) => paletteValue(PaletteEntryKind.action, id),
  command: (id: string) => paletteValue(PaletteEntryKind.command, id),
  record: (key: string) => paletteValue(PaletteEntryKind.record, key),
}

const noActions: readonly AnyAction[] = []
const noCommands: readonly AppCommand[] = []
const noSearch = defineSearch({ resources: [] })
const noTarget = { kind: ActionTargetKind.none } as const

const toasted = () => undefined

/**
 * Runs a palette entry. `call` is the press behind it (`{ event }` from the palette, `{ reason: "shortcut" }`);
 * without one (an agent's `run` on the palette, app code), it runs as the `DataLayer`'s agent for the person, and an
 * entry that can't run throws with why.
 */
type RunCommand = (value: string, call?: ActionCall) => boolean

const shortcutCall = { reason: "shortcut" } as const

function ManifestShortcut<Route>({ nav, entry }: { nav: Nav<Route>; entry: ShortcutDef }) {
  const text = useResolveText()
  const { session } = useDataLayer()
  const group = text(entry.group)
  useAppShortcut(entry.keys, () => nav.shortcuts().run(entry.id, { session }), {
    id: entry.id,
    tracker: appShortcuts,
    description: text(entry.label),
    ...(group === undefined || group === "" ? {} : { group }),
    ...(entry.can ? { when: () => nav.shortcuts().check(entry.id, { session }) === true } : {}),
  })
  return null
}

function ActionShortcut({ action: given, run }: { action: AnyAction; run: RunCommand }) {
  const action = useLocalized(given)
  useAppShortcut(action.options.shortcut, () => run(navCommandValue.action(action.id), shortcutCall), {
    id: action.id,
    tracker: appShortcuts,
    description: action.label,
  })
  return null
}

function CommandKeys({ command, run }: { command: AppCommand; run: RunCommand }) {
  const { i18n } = useDataLayer()
  useAppShortcut(command.options.shortcut, () => run(navCommandValue.command(command.id), shortcutCall), {
    id: command.id,
    tracker: appShortcuts,
    description: command.in(i18n).label,
  })
  return null
}

/**
 * Registers `nav.shortcuts()` and the global actions' and commands' shortcuts while mounted: never while typing in a
 * field, and a collision is reported in development. `NavShell` and `NavCommand` mount it.
 */
function NavShortcuts<Route>({
  nav,
  actions = noActions,
  commands = noCommands,
  run,
}: {
  nav: Nav<Route>
  actions?: readonly AnyAction[]
  commands?: readonly AppCommand[]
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
      {commands.map((command) =>
        command.options.shortcut === undefined ? null : <CommandKeys key={command.id} command={command} run={run} />,
      )}
    </>
  )
}

function nameOf(target: PaletteTarget | undefined) {
  if (target?.kind === PaletteEntryKind.page) return "navigate"
  if (target?.kind === PaletteEntryKind.action) return target.action.id
  return target?.kind === PaletteEntryKind.command ? target.command.id : "run"
}

type UseNavCommandOptions = {
  commands?: readonly AppCommand[] | undefined
  search?: Search | undefined
  /** The palette's text, which `search` looks for. */
  query?: string
}

type Listed = { session: Session | undefined; entries: readonly PaletteEntry[] }

/**
 * Runs a palette's entries, for `NavCommandGroups` in a palette of your own: `run` takes an entry's value, `searched`
 * is what `search` found for `query`, and `dialogs` draws the confirmations, the actions' forms and the agents' groups.
 */
function useNavCommand<Route>(
  nav: Nav<Route>,
  actions: readonly AnyAction[] = noActions,
  { commands = noCommands, search, query = "" }: UseNavCommandOptions = {},
) {
  const layer = useDataLayer()
  const { labels, session, i18n, router, errors } = layer
  const agentSession = useAgentSession()
  const client = useQueryClient()
  const [pending, setPending] = useState<AnyAction | AppCommand | null>(null)
  const [records] = useState(() => new Map<string, SearchHit>())
  const listed = useRef<Listed | undefined>(undefined)
  const searched = useSearch(search ?? noSearch, query, { enabled: search !== undefined })
  const palette = useMemo(
    () => createPalette({ nav, actions, commands, search, records }),
    [nav, actions, commands, search, records],
  )
  const contextOf = (acting: Session | undefined) => ({ session: acting, locale: i18n, notAllowed: labels.notAllowed })

  const runCommand = (command: AppCommand, acting: Session | undefined) =>
    command.execute({ session: acting, router, notAllowed: labels.notAllowed })

  const failed = (error: unknown) => {
    const why =
      error instanceof AppActionRefusedError
        ? (error.reason ?? error.text)
        : errors.text(errors.classify(error), i18n, labels.errors)
    toast.error(labels.failed, { description: why })
  }

  const start = (target: PaletteTarget, acting: Session | undefined): Promise<unknown> | undefined => {
    if (target.kind === PaletteEntryKind.page) nav.navigate(target.item.id)
    else if (target.kind === PaletteEntryKind.record) router?.navigate(target.hit.path)
    else if (target.kind === PaletteEntryKind.shortcut) nav.shortcuts().run(target.shortcut.id, { session: acting })
    else if (target.kind === PaletteEntryKind.action) {
      if (runsAtOnce(target.action)) return runActionNow(client, target.action, noTarget, { ...layer, session: acting })
      setPending(target.action)
    } else if (target.command.confirm) setPending(target.command)
    else return runCommand(target.command, acting)
    return undefined
  }

  const run: RunCommand = (given, call) => {
    const pressed = call?.event !== undefined || call?.reason !== undefined
    const acting = pressed ? session : agentSession
    const value = paletteValueOf(given)
    palette.remember(searched.results)
    const target = palette.find(value, contextOf(acting))
    const allowed = palette.check(value, contextOf(acting))
    if (!target || allowed !== true) {
      const why = allowed === true ? value : allowed.reason
      if (pressed) toast.error(labels.failed, { description: why })
      return unavailableBecause(nameOf(target), why, labels.refusal, call)
    }
    const running = start(target, acting)
    void running?.catch(target.kind === PaletteEntryKind.command ? failed : toasted)
    return true
  }

  const agentContext = contextOf(agentSession)
  const handle: NavCommandHandle = {
    refusal: labels.refusal,
    entries: () =>
      (listed.current?.session === agentSession ? listed.current?.entries : undefined) ??
      palette.entries("", agentContext),
    async search(text) {
      const entries = await palette.search(text, agentContext)
      listed.current = { session: agentSession, entries }
      return entries
    },
    refuse(value, approved) {
      const allowed = palette.check(value, agentContext)
      if (allowed !== true) return allowed.reason
      const target = palette.find(value, agentContext)
      const confirms = target?.kind === PaletteEntryKind.command && target.command.confirm !== undefined
      if (confirms === approved) return undefined
      return approved
        ? labels.palette.needsNoApproval(labels.palette.tool)
        : labels.palette.needsApproval(labels.palette.confirmTool)
    },
    run(value) {
      const target = palette.find(value, agentContext)
      if (!target) return Promise.resolve(false)
      if (target.kind === PaletteEntryKind.command) return runCommand(target.command, agentSession)
      return start(target, agentSession) ?? Promise.resolve(true)
    },
  }

  const close = () => {
    setPending(null)
  }
  const command = pending !== null && isCommand(pending) ? pending.in(i18n) : undefined
  const action = pending !== null && !isCommand(pending) ? pending : undefined
  const tools = actions.length > 0 || commands.length > 0 || search !== undefined
  const dialogs: ReactNode = (
    <>
      {action === undefined ? null : (
        <ResourceActionButton
          action={action}
          target={noTarget}
          hideTrigger
          open
          onOpenChange={(open) => {
            if (!open) close()
          }}
          onDone={close}
        />
      )}
      {command?.confirm === undefined ? null : (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) close()
          }}
          tone={command.destructive ? "destructive" : "default"}
          agentConfirm={command.confirm.description ?? command.confirm.title ?? command.label}
          title={command.confirm.title ?? command.label}
          description={command.confirm.description}
          confirmLabel={command.confirm.confirmLabel ?? command.label}
          labels={{ cancel: command.confirm.cancelLabel ?? labels.cancel }}
          onConfirm={() => runCommand(command, session)}
        />
      )}
      {tools ? (
        <PaletteAgent
          handle={handle}
          aria-label={labels.palette.tool}
          data-slot="nav-command-agent"
          className="sr-only"
        />
      ) : null}
      {commands.some((one) => one.confirm !== undefined) ? (
        <ConfirmAgent
          handle={handle}
          aria-label={labels.palette.confirmTool}
          data-agent-confirm={labels.palette.confirmTool}
          data-slot="nav-command-confirm-agent"
          className="sr-only"
        />
      ) : null}
    </>
  )
  const searchFailed = searched.error !== undefined || (searched.results?.failed.length ?? 0) > 0
  const status = searched.isFetching ? "loading" : searchFailed ? "error" : "idle"
  return {
    run,
    dialogs,
    searched,
    status,
    statusText: searched.isFetching ? labels.palette.searching : searchFailed ? labels.palette.searchFailed : undefined,
  } as const
}

type NavCommandProps<Route> = Omit<NavCommandGroupsProps<Route>, "results" | "query" | "pages"> & {
  /** `defineSearch`: the records it finds as you type, under their resource. */
  search?: Search
  /** Registers the pages', actions' and commands' shortcuts. Default true; leave it off beside a `NavShell`. */
  shortcuts?: boolean
  trigger: ReactNode
  /** Opens it from anywhere: `"mod+k"` is ⌘K on Apple's platforms and Ctrl+K elsewhere. None by default. */
  shortcut?: string
  title?: string
  placeholder?: string
} & DialogButtonsProps

/**
 * A ⌘K palette of its own, for an app without `NavShell`: pages, favourites and recents from the nav, the global
 * actions, the app's `defineCommand`s and the records `defineSearch` finds. Agents get a "Command palette" group with
 * `search(text)` and `run(value)`; a command that confirms runs from "Commands that need approval", which carries
 * `data-agent-confirm`.
 */
function NavCommand<Route>({
  nav,
  actions = noActions,
  commands = noCommands,
  search,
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
  const [query, setQuery] = useState("")
  const command = useNavCommand(nav, actions, { commands, search, query })
  const searches = search !== undefined
  return (
    <>
      <CommandDialog
        controller={controller}
        onOpenChange={(open) => {
          if (open) setQuery("")
        }}
      >
        <CommandDialogTrigger shortcut={shortcut}>
          {trigger}
          {shortcut === undefined ? null : <CommandDialogShortcut />}
        </CommandDialogTrigger>
        <CommandDialogContent
          title={title ?? (searches ? labels.palette.title : labels.goTo)}
          {...frameProps({ closeButton, maximizable, dialogLabels })}
        >
          <Command
            query={query}
            onQueryChange={(text) => {
              setQuery(text)
            }}
            status={command.status}
            onAction={(value, details) => {
              command.run(value, details)
              controller.close()
            }}
          >
            <CommandInput
              aria-label={searches ? labels.palette.title : labels.search(labels.pages)}
              placeholder={placeholder ?? (searches ? labels.palette.placeholder : undefined)}
            />
            {searches ? <CommandStatus>{command.statusText}</CommandStatus> : null}
            <CommandEmpty>{command.searched.isFetching ? null : labels.palette.noResults(query)}</CommandEmpty>
            <CommandList>
              <NavCommandGroups
                nav={nav}
                actions={actions}
                commands={commands}
                results={command.searched.results}
                query={query}
              />
            </CommandList>
          </Command>
        </CommandDialogContent>
      </CommandDialog>
      {command.dialogs}
      {shortcuts ? <NavShortcuts nav={nav} actions={actions} commands={commands} run={command.run} /> : null}
    </>
  )
}

export { NavCommand, NavCommandGroups, navCommandValue, NavShortcuts, useNavCommand }
export type { NavCommandGroupsProps, NavCommandProps, RunCommand, UseNavCommandOptions }
