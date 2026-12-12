"use client"

import {
  ActionTargetKind,
  AppActionRefusedError,
  defineSearch,
  isRefusal,
  resolveText,
  type Command,
  type Nav,
  type ResolvedConfirm,
  type Search,
  type SearchHit,
} from "@eskais/app-sdk"
import { useDataLayer, useNav, useSearch } from "@eskais/app-sdk/react"
import { useRef, useState } from "react"

import type { AppCommandHandle, PaletteEntry } from "@/components/ui/app-command-palette-primitive"
import { navCommandValue, useNavCommand, type RunCommand } from "@/components/ui/nav-command"
import type { AnyAction } from "@/components/ui/resource-actions"
import { toast } from "@/components/ui/toast"
import { unavailable } from "@/lib/action-refusal"

const commandPrefix = "app:command:"
const recordPrefix = "app:record:"

const appCommandValue = {
  command: (id: string) => `${commandPrefix}${id}`,
  record: (key: string) => `${recordPrefix}${key}`,
}

const noSearch = defineSearch({ resources: [] })
const noActions: readonly AnyAction[] = []
const noCommands: readonly Command[] = []

const clause = (why: string) => why.trim().replace(/[.!?…]\s*$/u, "")

const matches = (label: string, text: string) => label.toLocaleLowerCase().includes(text.trim().toLocaleLowerCase())

const failure = (error: unknown, fallback: string) =>
  error instanceof AppActionRefusedError
    ? (error.reason ?? error.message)
    : error instanceof Error
      ? error.message
      : fallback

type AppCommandOptions<Route> = {
  nav: Nav<Route>
  /** Global actions (`defineAction` with no target): listed off, with why, when the session can't run them. */
  actions?: readonly AnyAction[] | undefined
  commands?: readonly Command[] | undefined
  search?: Search | undefined
}

type Confirming = { command: Command; confirm: ResolvedConfirm }

/**
 * What `AppCommandPalette` runs: pages and global actions through `useNavCommand`, the `defineCommand`s (one that
 * confirms or is destructive asks first), and the records `search` finds for `query`.
 */
function useAppCommand<Route>(
  { nav, actions = noActions, commands = noCommands, search }: AppCommandOptions<Route>,
  query: string,
) {
  const { labels, session, i18n, router } = useDataLayer()
  const state = useNav(nav)
  const navCommand = useNavCommand(nav, actions)
  const searched = useSearch(search ?? noSearch, query, { enabled: search !== undefined })
  const [confirming, setConfirming] = useState<Confirming | null>(null)
  const found = useRef(new Map<string, SearchHit>())
  const agentEntries = useRef<PaletteEntry[] | undefined>(undefined)
  const shown = new Map((searched.results?.hits ?? []).map((hit) => [hit.key, hit]))
  const hitOf = (value: string) => {
    const key = value.slice(recordPrefix.length)
    return shown.get(key) ?? found.current.get(key)
  }

  const commandOf = (value: string) =>
    value.startsWith(commandPrefix)
      ? commands.find((command) => command.id === value.slice(commandPrefix.length))
      : undefined
  const confirmOf = (command: Command): ResolvedConfirm | undefined => {
    const label = command.label(i18n)
    return (
      command.confirm(i18n) ??
      (command.destructive ? { title: label, description: undefined, confirmLabel: label } : undefined)
    )
  }
  const reasonOf = (command: Command) => {
    const allowed = command.check({ session, notAllowed: labels.notAllowed })
    return allowed === true ? undefined : allowed.reason
  }
  const execute = (command: Command) => command.execute({ session, router, notAllowed: labels.notAllowed })

  const run: RunCommand = (value, call) => {
    const command = commandOf(value)
    if (command) {
      const why = reasonOf(command)
      if (why !== undefined) return unavailable(command.id, `isn't available: ${clause(why)}`, call)
      const confirm = confirmOf(command)
      if (confirm) setConfirming({ command, confirm })
      else
        void execute(command).catch((error: unknown) => {
          toast.error(labels.failed, { description: failure(error, labels.failed) })
        })
      return true
    }
    if (value.startsWith(recordPrefix)) {
      const hit = hitOf(value)
      if (!hit) return unavailable("open", "isn't available: no result has this value; search first", call)
      router?.navigate(hit.path)
      return true
    }
    return navCommand.run(value, call)
  }

  const known = (value: string) =>
    state.items.some((item) => navCommandValue.page(item.id) === value) ||
    actions.some((action) => navCommandValue.action(action.id) === value)

  const offered = (text: string): PaletteEntry[] => [
    ...state.items
      .map((item) => ({
        value: navCommandValue.page(item.id),
        label: resolveText(item.label, i18n),
        group: labels.goTo,
      }))
      .filter((entry) => matches(entry.label, text)),
    ...actions
      .map((action) => action.in(i18n))
      .filter((action) => matches(action.label, text))
      .map((action) => {
        const allowed = action.check({ kind: ActionTargetKind.none }, { session, notAllowed: labels.notAllowed })
        return {
          value: navCommandValue.action(action.id),
          label: action.label,
          group: labels.actions,
          ...(isRefusal(allowed) ? { reason: allowed.reason } : {}),
        }
      }),
    ...commands
      .filter((command) => command.listed({ session }) && matches(command.label(i18n), text))
      .map((command) => {
        const why = reasonOf(command)
        return {
          value: appCommandValue.command(command.id),
          label: command.label(i18n),
          group: command.group(i18n) ?? labels.palette.commands,
          ...(why === undefined ? {} : { reason: why }),
          ...(confirmOf(command) ? { confirm: true } : {}),
        }
      }),
  ]

  const handle: AppCommandHandle = {
    entries: () => agentEntries.current ?? offered(""),
    async search(text) {
      const entries = offered(text)
      agentEntries.current = entries
      if (!search) return entries
      const results = await search.query(text, { session, locale: i18n })
      for (const hit of results.hits) found.current.set(hit.key, hit)
      const all = [
        ...entries,
        ...results.groups.flatMap((group) =>
          group.hits.map((hit) => ({ value: appCommandValue.record(hit.key), label: hit.title, group: group.label })),
        ),
      ]
      agentEntries.current = all
      return all
    },
    refuse(value, approved) {
      const command = commandOf(value)
      if (command) {
        if (!command.listed({ session })) return `nothing named "${value}" in the palette`
        const why = reasonOf(command)
        if (why !== undefined) return why
        const needs = confirmOf(command) !== undefined
        if (needs && !approved) return `it needs a person's approval: run it from "${labels.palette.confirmTool}"`
        if (!needs && approved) return `it needs no approval: run it from "${labels.palette.tool}"`
        return undefined
      }
      if (approved) return `only commands that need approval run here, not "${value}"`
      if (value.startsWith(recordPrefix)) return hitOf(value) ? undefined : "no result has this value; search first"
      return known(value) ? undefined : `nothing named "${value}" in the palette`
    },
    run(value) {
      const command = commandOf(value)
      if (command) return Promise.resolve(execute(command))
      return Promise.resolve(run(value))
    },
  }

  const confirmed = (open: boolean) => {
    if (!open) setConfirming(null)
  }

  return {
    run,
    handle,
    searched,
    confirming,
    confirmed,
    execute,
    reasonOf,
    confirmOf,
    dialogs: navCommand.dialogs,
  }
}

export { appCommandValue, useAppCommand }
export type { AppCommandOptions }
