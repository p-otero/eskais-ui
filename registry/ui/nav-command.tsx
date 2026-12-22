"use client"

import { dataLabelsOf, paletteLabelsOf } from "@eskais/app-sdk"
import type { Command as AppCommand } from "@eskais/app-sdk/features"
import { type Search } from "@eskais/app-sdk/features"
import { useLabels } from "@eskais/app-sdk/react"
import { useState, type ReactNode } from "react"

import { Command, CommandEmpty, CommandInput, CommandList, CommandStatus } from "@/components/ui/command"
import {
  CommandDialog,
  CommandDialogContent,
  CommandDialogShortcut,
  CommandDialogTrigger,
  createCommandDialogController,
} from "@/components/ui/command-dialog"
import { frameProps, type DialogButtonsProps } from "@/components/ui/dialog-window"
import { NavCommandGroups, type NavCommandGroupsProps } from "@/components/ui/nav-command-groups"
import {
  navCommandValue,
  NavShortcuts,
  useNavCommand,
  type RunCommand,
  type UseNavCommandOptions,
} from "@/components/ui/nav-command-run"
import type { AnyAction } from "@/components/ui/resource-actions"

const noActions: readonly AnyAction[] = []
const noCommands: readonly AppCommand[] = []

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
  const labels = useLabels(dataLabelsOf)
  const paletteLabels = useLabels(paletteLabelsOf)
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
          title={title ?? (searches ? paletteLabels.title : labels.goTo)}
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
              aria-label={searches ? paletteLabels.title : labels.search(labels.pages)}
              placeholder={placeholder ?? (searches ? paletteLabels.placeholder : undefined)}
            />
            {searches ? <CommandStatus>{command.statusText}</CommandStatus> : null}
            <CommandEmpty>{command.searched.isFetching ? null : paletteLabels.noResults(query)}</CommandEmpty>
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
