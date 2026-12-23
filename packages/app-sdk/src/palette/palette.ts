import { checkAction, type AnyAction } from "../action/action.ts"
import { TargetKind } from "../core/constants.ts"
import type { CheckContext, RunOptions } from "../core/contracts.ts"
import { allowedDecision, type Decision, deniedDecision, isAllowed } from "../core/decision.ts"
import { ownText } from "../i18n/current-locale.ts"
import { actionsEn, goToEn, paletteEn } from "../i18n/catalog-en-parts.ts"
import { resolveText, type Locale } from "../i18n/locale.ts"
import type { NavItem } from "../navigation/nav.ts"
import type { ShortcutDef, Shortcuts } from "../navigation/define-shortcuts.ts"
import type { Command } from "./command.ts"
import { foldText, type Search, type SearchHit, type SearchResults } from "./search.ts"

const english = { actions: actionsEn, goTo: goToEn, palette: paletteEn }

/** What an entry runs. */
export const PaletteEntryKind = {
  page: "page",
  action: "action",
  command: "command",
  shortcut: "shortcut",
  record: "record",
} as const
export type PaletteEntryKind = (typeof PaletteEntryKind)[keyof typeof PaletteEntryKind]

const prefixes = {
  [PaletteEntryKind.page]: "nav:page:",
  [PaletteEntryKind.action]: "nav:action:",
  [PaletteEntryKind.command]: "nav:command:",
  [PaletteEntryKind.shortcut]: "nav:shortcut:",
  [PaletteEntryKind.record]: "nav:record:",
} as const satisfies Record<PaletteEntryKind, string>

/** An entry's value in the list, from what it runs and its id: `paletteValue(PaletteEntryKind.page, "orders")`. */
export const paletteValue = (kind: PaletteEntryKind, id: string) => `${prefixes[kind]}${id}`

/** One thing the palette offers, as an agent reads it. */
export type PaletteEntry = {
  readonly value: string
  readonly kind: PaletteEntryKind
  readonly label: string
  readonly group: string
  /** Why it can't run now; it shows off with this reason. */
  readonly reason?: string
  /** A person approves it before it runs for an agent. */
  readonly confirm?: boolean
}

export type PaletteTarget =
  | { readonly kind: typeof PaletteEntryKind.page; readonly item: NavItem }
  | { readonly kind: typeof PaletteEntryKind.action; readonly action: AnyAction }
  | { readonly kind: typeof PaletteEntryKind.command; readonly command: Command }
  | { readonly kind: typeof PaletteEntryKind.shortcut; readonly shortcut: ShortcutDef }
  | { readonly kind: typeof PaletteEntryKind.record; readonly hit: SearchHit }

/** What the palette reads of a `defineNav`. */
export type PaletteNav = {
  visibleItems(context?: CheckContext): readonly NavItem[]
  checkNavigate(id: string, context?: CheckContext): Decision
  shortcuts(): Shortcuts
}

export type PaletteOptions = {
  nav: PaletteNav
  /** Global actions: `defineAction` with no target. */
  actions?: readonly AnyAction[] | undefined
  commands?: readonly Command[] | undefined
  search?: Search | undefined
  /** The records found, by `SearchHit.key`, for a palette made again over the same ones. Its own by default. */
  records?: Map<string, SearchHit> | undefined
}

/** The session asking and the language the entries are worded in (the app's by default). */
export type PaletteContext = CheckContext & { locale?: Locale | undefined }
export type PaletteSearchOptions = RunOptions & PaletteContext

export type Palette = {
  readonly options: PaletteOptions
  /** Its pages, actions, commands and shortcuts whose label matches `text`; all of them without one. */
  entries(text?: string, context?: PaletteContext): readonly PaletteEntry[]
  /** `entries`, then the records the search finds, which `find` and `check` know from then on. */
  search(text: string, options?: PaletteSearchOptions): Promise<readonly PaletteEntry[]>
  /** The records someone else's search found, so their values run too. */
  remember(results: SearchResults | undefined): void
  /** What `value` runs; `undefined` for a value the session isn't offered. */
  find(value: string, context?: PaletteContext): PaletteTarget | undefined
  check(value: string, context?: PaletteContext): Decision
}

const noTarget = { kind: TargetKind.none } as const

/** What ⌘K offers over the manifest: its pages, the global actions, the commands, the shortcuts and found records. */
export function createPalette(options: PaletteOptions): Palette {
  const { nav, actions = [], commands = [], search, records: found = new Map<string, SearchHit>() } = options

  const shortcutsFor = (context: PaletteContext) => {
    const shortcuts = nav.shortcuts()
    return shortcuts.entries.filter((bound) => bound.palette !== false && isAllowed(shortcuts.check(bound.id, context)))
  }

  function checkTarget(target: PaletteTarget, context: PaletteContext): Decision {
    if (target.kind === PaletteEntryKind.page) return nav.checkNavigate(target.item.id, context)
    if (target.kind === PaletteEntryKind.action) return checkAction(target.action.in(context.locale), noTarget, context)
    if (target.kind === PaletteEntryKind.command)
      return checkAction(target.command.in(context.locale), noTarget, context)
    if (target.kind === PaletteEntryKind.shortcut) return nav.shortcuts().check(target.shortcut.id, context)
    return allowedDecision()
  }

  function entry(
    target: PaletteTarget,
    words: { id: string; label: string; group: string; confirm?: boolean },
    context: PaletteContext,
  ): PaletteEntry {
    const allowed = checkTarget(target, context)
    return {
      value: paletteValue(target.kind, words.id),
      kind: target.kind,
      label: words.label,
      group: words.group,
      ...(isAllowed(allowed) ? {} : { reason: allowed.reason }),
      ...(words.confirm === true ? { confirm: true } : {}),
    }
  }

  function entries(text = "", context: PaletteContext = {}): readonly PaletteEntry[] {
    const { locale, session } = context
    const wanted = foldText(text)
    const actionsGroup = ownText(english, "actions", undefined, locale)
    const pages = nav
      .visibleItems(session === undefined ? undefined : { session })
      .map((item) =>
        entry(
          { kind: PaletteEntryKind.page, item },
          { id: item.id, label: resolveText(item.label, locale), group: ownText(english, "goTo", undefined, locale) },
          context,
        ),
      )
    const globals = actions
      .filter((action) => action.visibleFor(noTarget, { session }))
      .map((action) =>
        entry(
          { kind: PaletteEntryKind.action, action },
          { id: action.id, label: action.in(locale).label, group: actionsGroup },
          context,
        ),
      )
    const own = commands
      .filter((command) => command.visibleFor(noTarget, { session }))
      .map((command) => command.in(locale))
      .map((command) =>
        entry(
          { kind: PaletteEntryKind.command, command },
          { id: command.id, label: command.label, group: command.group, confirm: command.confirm !== undefined },
          context,
        ),
      )
    const keys = shortcutsFor(context).map((shortcut) =>
      entry(
        { kind: PaletteEntryKind.shortcut, shortcut },
        {
          id: shortcut.id,
          label: resolveText(shortcut.label, locale),
          group: resolveText(shortcut.group, locale) ?? actionsGroup,
        },
        context,
      ),
    )
    return [...pages, ...globals, ...own, ...keys].filter((one) => foldText(one.label).includes(wanted))
  }

  function remember(results: SearchResults | undefined) {
    for (const hit of results?.hits ?? []) found.set(hit.key, hit)
  }

  function find(value: string, context: PaletteContext = {}): PaletteTarget | undefined {
    const idOf = (kind: PaletteEntryKind) =>
      value.startsWith(prefixes[kind]) ? value.slice(prefixes[kind].length) : undefined
    const { session } = context
    const item = nav
      .visibleItems(session === undefined ? undefined : { session })
      .find((one) => one.id === idOf(PaletteEntryKind.page))
    if (item) return { kind: PaletteEntryKind.page, item }
    const action = actions.find((one) => one.id === idOf(PaletteEntryKind.action))
    if (action?.visibleFor(noTarget, { session }) === true) return { kind: PaletteEntryKind.action, action }
    const command = commands.find((one) => one.id === idOf(PaletteEntryKind.command))
    if (command?.visibleFor(noTarget, { session }) === true) return { kind: PaletteEntryKind.command, command }
    const shortcut = shortcutsFor(context).find((one) => one.id === idOf(PaletteEntryKind.shortcut))
    if (shortcut) return { kind: PaletteEntryKind.shortcut, shortcut }
    const hit = found.get(idOf(PaletteEntryKind.record) ?? "")
    return hit ? { kind: PaletteEntryKind.record, hit } : undefined
  }

  return {
    options,
    entries,
    async search(text, given = {}) {
      const offered = entries(text, given)
      if (!search) return offered
      const { session, signal, locale } = given
      const results = await search.query(text, { session, signal, locale })
      remember(results)
      const records = results.groups.flatMap((group) =>
        group.hits.map((hit): PaletteEntry => ({
          value: paletteValue(PaletteEntryKind.record, hit.key),
          kind: PaletteEntryKind.record,
          label: hit.title,
          group: group.label,
        })),
      )
      return [...offered, ...records]
    },
    remember,
    find,
    check(value, context = {}) {
      const target = find(value, context)
      return target
        ? checkTarget(target, context)
        : deniedDecision(ownText(english, "palette.notOffered", { id: value }, context.locale))
    },
  }
}
