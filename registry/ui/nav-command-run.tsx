"use client"

import { ActionRefusedError } from "@eskais/app-sdk"
import { appShortcuts, createPalette, isCommand, PaletteEntryKind, paletteValue } from "@eskais/app-sdk/blocks"
import { dataLabelsOf, paletteLabelsOf } from "@eskais/app-sdk"
import { DecisionKind, type Nav, type Session, type ShortcutDef } from "@eskais/app-sdk"
import {
  defineSearch,
  type Command as AppCommand,
  type PaletteEntry,
  type PaletteTarget,
  type Search,
  type SearchHit,
} from "@eskais/app-sdk/features"
import { runActionNow, throwIfFailed, useLabels } from "@eskais/app-sdk/react"
import { runsAtOnce } from "@eskais/app-sdk/blocks/react"
import { useAgentSession } from "@eskais/app-sdk/react"
import { useDataLayer, useLocalized, useNav } from "@eskais/app-sdk/react"
import { useSearch } from "@eskais/app-sdk/features/react"
import { useQueryClient } from "@tanstack/react-query"
import { createParts } from "@ui-sdk/react/primitive"
import { useMemo, useRef, useState, type ReactNode } from "react"

import { paletteValueOf } from "@/components/ui/nav-palette-value"
import { navCommand, navCommandConfirm, type NavCommandHandle } from "@/components/ui/nav-command-primitive"
import type { AnyAction } from "@/components/ui/resource-actions"
import { showNotice } from "@/components/ui/resource-notice"
import { useResolveText } from "@/components/ui/resource-kit"
import { toast } from "@/components/ui/toast"
import { useAppShortcut } from "@/components/ui/use-app-shortcut"
import { LoadStart, lazyModule } from "@/components/ui/use-lazy-module"
import { unavailableBecause, type ActionCall } from "@/lib/action-refusal"

// Perf: an action's form and a command's confirmation load once the page is idle, or when one is picked.
const dialogsPart = lazyModule(() => import("@/components/ui/nav-command-dialogs"), { start: LoadStart.idle })
type DialogsPart = typeof import("@/components/ui/nav-command-dialogs")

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
    ...(entry.can ? { when: () => nav.shortcuts().check(entry.id, { session }).kind === DecisionKind.allowed } : {}),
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
  const { locale } = useDataLayer()
  useAppShortcut(command.options.shortcut, () => run(navCommandValue.command(command.id), shortcutCall), {
    id: command.id,
    tracker: appShortcuts,
    description: command.in(locale).label,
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
  const { session, locale, router, errors } = layer
  const labels = useLabels(dataLabelsOf)
  const paletteLabels = useLabels(paletteLabelsOf)
  const agentSession = useAgentSession()
  const client = useQueryClient()
  const [pending, setPending] = useState<{ part: DialogsPart; entry: AnyAction | AppCommand } | null>(null)
  const [records] = useState(() => new Map<string, SearchHit>())
  const listed = useRef<Listed | undefined>(undefined)
  const searched = useSearch(search ?? noSearch, query, { enabled: search !== undefined })
  const palette = useMemo(
    () => createPalette({ nav, actions, commands, search, records }),
    [nav, actions, commands, search, records],
  )
  const contextOf = (acting: Session | undefined) => ({ session: acting, locale, notAllowed: labels.notAllowed })

  const runCommand = (command: AppCommand, acting: Session | undefined) =>
    runActionNow(command, { client, layer: { ...layer, session: acting }, notify: showNotice }).then(throwIfFailed)

  const failed = (error: unknown) => {
    const why =
      error instanceof ActionRefusedError
        ? error.decision.reason
        : errors.text(errors.classify(error), locale, labels.errors)
    toast.error(labels.failed, { description: why })
  }

  // Spec: a dialog whose code couldn't load says so, to a person and to an agent, and the next pick loads it again.
  const ask = (entry: AnyAction | AppCommand): Promise<unknown> | undefined => {
    const part = dialogsPart.loaded()
    if (part === undefined)
      return dialogsPart.load().then((loaded) => {
        setPending({ part: loaded, entry })
      }, failed)
    setPending({ part, entry })
    return undefined
  }

  const start = (target: PaletteTarget, acting: Session | undefined): Promise<unknown> | undefined => {
    if (target.kind === PaletteEntryKind.page) nav.navigate(target.item.id)
    else if (target.kind === PaletteEntryKind.record) router?.navigate(target.hit.path)
    else if (target.kind === PaletteEntryKind.shortcut) nav.shortcuts().run(target.shortcut.id, { session: acting })
    else if (target.kind === PaletteEntryKind.action) {
      if (runsAtOnce(target.action))
        return runActionNow(target.action, { client, layer: { ...layer, session: acting }, notify: showNotice }).then(
          throwIfFailed,
        )
      return ask(target.action)
    } else if (target.command.confirm) return ask(target.command)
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
    if (!target || allowed.kind !== DecisionKind.allowed) {
      const why = allowed.kind === DecisionKind.allowed ? value : allowed.reason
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
      if (allowed.kind !== DecisionKind.allowed) return allowed.reason
      const target = palette.find(value, agentContext)
      const confirms = target?.kind === PaletteEntryKind.command && target.command.confirm !== undefined
      if (confirms === approved) return undefined
      return approved
        ? paletteLabels.needsNoApproval(paletteLabels.tool)
        : paletteLabels.needsApproval(paletteLabels.confirmTool)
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
  const tools = actions.length > 0 || commands.length > 0 || search !== undefined
  const dialogs: ReactNode = (
    <>
      {pending === null ? null : (
        <pending.part.NavPendingDialog
          action={isCommand(pending.entry) ? undefined : pending.entry}
          command={isCommand(pending.entry) ? pending.entry.in(locale) : undefined}
          cancel={labels.cancel}
          close={close}
          confirm={(chosen) => runCommand(chosen, session)}
        />
      )}
      {tools ? <PaletteAgent handle={handle} aria-label={paletteLabels.tool} className="sr-only" /> : null}
      {commands.some((one) => one.confirm !== undefined) ? (
        <ConfirmAgent
          handle={handle}
          aria-label={paletteLabels.confirmTool}
          data-agent-confirm={paletteLabels.confirmTool}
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
    statusText: searched.isFetching ? paletteLabels.searching : searchFailed ? paletteLabels.searchFailed : undefined,
  } as const
}

export { navCommandValue, NavShortcuts, useNavCommand }
export type { RunCommand, UseNavCommandOptions }
