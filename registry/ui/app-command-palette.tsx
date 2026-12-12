"use client"

import { ActionTargetKind, appShortcuts, isRefusal, type Command, type SearchResults } from "@eskais/app-sdk"
import { useDataLayer, useLocalized } from "@eskais/app-sdk/react"
import { createParts } from "@ui-sdk/react/primitive"
import { useState, type ComponentType, type ReactNode } from "react"

import { appCommand, appCommandConfirm } from "@/components/ui/app-command-palette-primitive"
import {
  Command as CommandRoot,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
  CommandStatus,
} from "@/components/ui/command"
import {
  CommandDialog,
  CommandDialogContent,
  CommandDialogShortcut,
  CommandDialogTrigger,
  createCommandDialogController,
} from "@/components/ui/command-dialog"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { frameProps, type DialogButtonsProps } from "@/components/ui/dialog-window"
import { NavCommandGroups, navCommandValue, NavShortcuts, type RunCommand } from "@/components/ui/nav-command"
import type { AnyAction } from "@/components/ui/resource-actions"
import { ShortcutHint } from "@/components/ui/shortcuts"
import { appCommandValue, useAppCommand, type AppCommandOptions } from "@/components/ui/use-app-command"
import { useAppShortcut } from "@/components/ui/use-app-shortcut"

const { Root: PaletteAgent } = createParts(appCommand, { root: "span" })
const { Root: ConfirmAgent } = createParts(appCommandConfirm, { root: "span" })

const shortcutCall = { reason: "shortcut" } as const

function isIcon(value: unknown): value is ComponentType<{ className?: string }> {
  return typeof value === "function" || (typeof value === "object" && value !== null && "$$typeof" in value)
}

function Reason({ reason }: { reason: string | undefined }) {
  return reason === undefined ? null : <span className="truncate text-caption text-muted-foreground">{reason}</span>
}

function ActionEntry({ action: given }: { action: AnyAction }) {
  const action = useLocalized(given)
  const { session, labels } = useDataLayer()
  const allowed = action.check({ kind: ActionTargetKind.none }, { session, notAllowed: labels.notAllowed })
  const reason = isRefusal(allowed) ? allowed.reason : undefined
  const shortcut = action.options.shortcut
  return (
    <CommandItem
      value={navCommandValue.action(action.id)}
      label={action.label}
      keywords={shortcut === undefined ? undefined : [shortcut]}
      disabled={reason !== undefined}
      data-agent-confirm={action.destructive ? action.label : undefined}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{action.label}</span>
        <Reason reason={reason} />
      </span>
      {shortcut === undefined ? null : <ShortcutHint keys={shortcut} />}
    </CommandItem>
  )
}

function CommandEntry({ command, reason }: { command: Command; reason: string | undefined }) {
  const { i18n } = useDataLayer()
  const label = command.label(i18n)
  const Icon = isIcon(command.options.icon) ? command.options.icon : undefined
  return (
    <CommandItem
      value={appCommandValue.command(command.id)}
      label={label}
      keywords={[...(command.options.keywords ?? []), ...(command.shortcut === undefined ? [] : [command.shortcut])]}
      disabled={reason !== undefined}
      data-agent-confirm={command.destructive ? label : undefined}
    >
      {Icon ? (
        <CommandItemIcon>
          <Icon />
        </CommandItemIcon>
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{label}</span>
        <Reason reason={reason} />
      </span>
      {command.shortcut === undefined ? null : <ShortcutHint keys={command.shortcut} />}
    </CommandItem>
  )
}

function CommandGroups({
  commands,
  reasonOf,
}: {
  commands: readonly Command[]
  reasonOf: (command: Command) => string | undefined
}) {
  const { session, i18n, labels } = useDataLayer()
  const groups = new Map<string, Command[]>()
  for (const command of commands) {
    if (!command.listed({ session })) continue
    const name = command.group(i18n) ?? labels.palette.commands
    groups.set(name, [...(groups.get(name) ?? []), command])
  }
  return [...groups].map(([name, entries]) => (
    <CommandGroup key={name}>
      <CommandGroupLabel>{name}</CommandGroupLabel>
      {entries.map((command) => (
        <CommandEntry key={command.id} command={command} reason={reasonOf(command)} />
      ))}
    </CommandGroup>
  ))
}

function SearchGroups({ results, query }: { results: SearchResults | undefined; query: string }) {
  return (results?.groups ?? []).map((group) => (
    <CommandGroup key={group.resource}>
      <CommandGroupLabel>{group.label}</CommandGroupLabel>
      {group.hits.map((hit) => (
        <CommandItem
          key={hit.key}
          value={appCommandValue.record(hit.key)}
          label={hit.title}
          keywords={[results?.text ?? "", query]}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate">{hit.title}</span>
            {hit.description === undefined ? null : (
              <span className="truncate text-caption text-muted-foreground">{hit.description}</span>
            )}
          </span>
        </CommandItem>
      ))}
    </CommandGroup>
  ))
}

function CommandKeys({ command, run }: { command: Command; run: RunCommand }) {
  const { i18n } = useDataLayer()
  useAppShortcut(command.shortcut, () => run(appCommandValue.command(command.id), shortcutCall), {
    id: command.id,
    tracker: appShortcuts,
    description: command.label(i18n),
  })
  return null
}

const noActions: readonly AnyAction[] = []
const noCommands: readonly Command[] = []

type AppCommandPaletteProps<Route> = AppCommandOptions<Route> & {
  trigger: ReactNode
  /** Default `mod+k`: ⌘K on Apple's platforms, Ctrl+K elsewhere. */
  shortcut?: string
  title?: string
  placeholder?: string
  /** Registers the pages', actions' and commands' shortcuts. Default true; leave it off beside a `NavShell`. */
  shortcuts?: boolean
} & DialogButtonsProps

/**
 * The app's ⌘K palette: pages, favourites and recents from the nav, the global actions and `defineCommand`s (off,
 * with why, when the session can't run them), and the records `defineSearch` finds as you type. Agents get a
 * "Command palette" group with `search(text)` and `run(value)`; destructive or confirming commands run from "Commands
 * that need approval", which carries `data-agent-confirm`.
 */
function AppCommandPalette<Route>({
  nav,
  actions = noActions,
  commands = noCommands,
  search,
  trigger,
  shortcut = "mod+k",
  title,
  placeholder,
  shortcuts = true,
  closeButton,
  maximizable,
  dialogLabels,
}: AppCommandPaletteProps<Route>) {
  const { labels } = useDataLayer()
  const [controller] = useState(createCommandDialogController)
  const [query, setQuery] = useState("")
  const palette = useAppCommand({ nav, actions, commands, search }, query)
  const { searched, confirming } = palette
  const failed = searched.error !== undefined || (searched.results?.failed.length ?? 0) > 0
  const approval = commands.some((command) => palette.confirmOf(command) !== undefined)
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
          <CommandDialogShortcut />
        </CommandDialogTrigger>
        <CommandDialogContent
          title={title ?? labels.palette.title}
          {...frameProps({ closeButton, maximizable, dialogLabels })}
        >
          <CommandRoot
            query={query}
            onQueryChange={(text) => {
              setQuery(text)
            }}
            status={searched.pending ? "loading" : failed ? "error" : "idle"}
            onAction={(value, details) => {
              palette.run(value, details)
              controller.close()
            }}
          >
            <CommandInput
              aria-label={title ?? labels.palette.title}
              placeholder={placeholder ?? labels.palette.placeholder}
            />
            <CommandStatus>
              {(state) => (state.loading ? labels.palette.searching : failed ? labels.palette.searchFailed : null)}
            </CommandStatus>
            <CommandEmpty>
              {(state) => (state.empty && !state.loading ? labels.palette.noResults(state.query) : null)}
            </CommandEmpty>
            <CommandList>
              <NavCommandGroups nav={nav} />
              {actions.length > 0 ? (
                <CommandGroup>
                  <CommandGroupLabel>{labels.actions}</CommandGroupLabel>
                  {actions.map((action) => (
                    <ActionEntry key={action.id} action={action} />
                  ))}
                </CommandGroup>
              ) : null}
              <CommandGroups commands={commands} reasonOf={palette.reasonOf} />
              <SearchGroups results={searched.results} query={query} />
            </CommandList>
          </CommandRoot>
        </CommandDialogContent>
      </CommandDialog>
      {palette.dialogs}
      {confirming ? (
        <ConfirmDialog
          open
          onOpenChange={palette.confirmed}
          tone={confirming.command.destructive ? "destructive" : "default"}
          agentConfirm={confirming.confirm.title}
          title={confirming.confirm.title}
          description={confirming.confirm.description}
          confirmLabel={confirming.confirm.confirmLabel}
          labels={{ cancel: labels.cancel }}
          onConfirm={() => palette.execute(confirming.command)}
        />
      ) : null}
      {shortcuts ? (
        <>
          <NavShortcuts nav={nav} actions={actions} run={palette.run} />
          {commands.map((command) => (
            <CommandKeys key={command.id} command={command} run={palette.run} />
          ))}
        </>
      ) : null}
      <PaletteAgent
        handle={palette.handle}
        aria-label={labels.palette.tool}
        data-slot="app-command-agent"
        className="sr-only"
      />
      {approval ? (
        <ConfirmAgent
          handle={palette.handle}
          aria-label={labels.palette.confirmTool}
          data-agent-confirm={labels.palette.confirmTool}
          data-slot="app-command-confirm-agent"
          className="sr-only"
        />
      ) : null}
    </>
  )
}

export { AppCommandPalette }
export type { AppCommandPaletteProps }
