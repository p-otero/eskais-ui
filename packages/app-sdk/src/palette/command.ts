import { actionCheck } from "../action/action-call.ts"
import { defineAction, type Action } from "../action/action.ts"
import { isAction } from "../action/is-action.ts"
import { ActionScope } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { isRecord } from "../core/guards.ts"
import { paletteEn } from "../i18n/catalog-en-palette.ts"
import { extendFollowing, followAppLocale, ownText } from "../i18n/current-locale.ts"
import { resolveText, type Locale, type Text } from "../i18n/locale.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { CanAnswer, CanContext, RegisteredIcon } from "../permissions/permissions.ts"
import type { ToneName } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"
import type { Shortcut } from "../navigation/shortcut-keys.ts"

const english = { palette: paletteEn }

export type CommandContext = {
  readonly session: Session | undefined
  /** The app's router when the command runs from its screens: the palette, a shortcut, an agent's step. */
  readonly router: RouterAdapter | undefined
  readonly signal: AbortSignal
}

/** As an action's `confirm`. */
export type CommandConfirm = {
  /** The command's label by default, as the button's. */
  title?: Text
  description?: Text
  /** `destructive`: an agent's run waits for a person's approval (`data-agent-confirm`). */
  tone?: ToneName
  confirmLabel?: Text
  cancelLabel?: Text
}

export type CommandOptions = {
  /** Stable: the palette's value, the agents' `run` id and the shortcut's id. */
  id: string
  /** `msg("commands.archiveDone")`. */
  label: Text
  /** The palette's group; the catalog's `palette.commands` by default. */
  group?: Text
  keywords?: readonly string[]
  icon?: RegisteredIcon
  /** `"mod+shift+a"`: runs it while the palette is mounted, never while typing in a field. */
  shortcut?: Shortcut
  /** As an action's: a refused command shows off with the reason, and `Hidden` leaves it out of the palette. */
  can?: (context: CanContext) => CanAnswer
  /** A person confirms first; `true` asks with the label. */
  confirm?: boolean | CommandConfirm
  run: (context: CommandContext) => unknown
}

/** What the palette shows a command with, besides an action's label, icon and shortcut. */
export type CommandPalette = {
  readonly group: Text | undefined
  readonly keywords: readonly string[]
}

/**
 * A global action with a place in the palette: it checks, confirms, runs through the app's audit, and an
 * agent runs it, like any action. `group` is the palette's group in the command's language.
 */
export type Command = Omit<Action<undefined, void, unknown>, "in"> & {
  readonly palette: CommandPalette
  readonly group: string
  in(locale: Locale | undefined): Command
}

const groupIn = (palette: CommandPalette, locale: Locale | undefined) =>
  resolveText(palette.group, locale) ?? ownText(english, "palette.commands", undefined, locale)

const actionText = (text: Text) => (_row: undefined, locale: Locale) => resolveText(text, locale) ?? ""

function confirmOf(confirm: boolean | CommandConfirm, label: Text) {
  if (confirm === false) return confirm
  const { title, description, tone, confirmLabel = label, cancelLabel } = isRecord(confirm) ? confirm : {}
  return {
    ...(title === undefined ? {} : { title: actionText(title) }),
    ...(description === undefined ? {} : { description: actionText(description) }),
    ...(tone === undefined ? {} : { tone }),
    confirmLabel: actionText(confirmLabel),
    ...(cancelLabel === undefined ? {} : { cancelLabel: actionText(cancelLabel) }),
  }
}

const contextOf = (call: CallContext): CommandContext => ({
  session: call.session,
  router: call.router,
  signal: call.signal,
})

/**
 * An app-wide command: a preset over a global action (`scope: global`) that the palette lists under its `group`, with
 * the same rule, confirmation, shortcut and run path as an action's. `app.as(user).run(command)` runs it from a script.
 */
export function defineCommand(options: CommandOptions): Command {
  const { group, keywords = [], run, confirm, label, can, ...shared } = options
  const action = defineAction<void, unknown>({
    ...shared,
    label: actionText(label),
    scope: ActionScope.global,
    ...(can === undefined ? {} : { can: ({ has, user }) => can({ has, user }) }),
    ...(confirm === undefined ? {} : { confirm: confirmOf(confirm, label) }),
    run: (_input, call) => Promise.resolve().then(() => run(contextOf(call))),
  })
  const palette: CommandPalette = { group, keywords }
  const checkIn =
    (check: Command[typeof actionCheck], locale: Locale | undefined): Command[typeof actionCheck] =>
    (target, context = {}) =>
      check(target, {
        ...context,
        notAllowed: context.notAllowed ?? ownText(english, "palette.commandRefused", { id: options.id }, locale),
      })
  const byLocale = new WeakMap<Locale, Command>()
  const at = (locale: Locale | undefined): Command => {
    if (!locale) return command
    const known = byLocale.get(locale)
    if (known) return known
    const localized = action.in(locale)
    const made: Command = {
      ...localized,
      palette,
      group: groupIn(palette, locale),
      [actionCheck]: checkIn(localized[actionCheck], locale),
      in: at,
    }
    byLocale.set(locale, made)
    return made
  }
  const command: Command = followAppLocale(
    Object.assign(extendFollowing(action, {}), {
      palette,
      group: "",
      [actionCheck]: checkIn(action[actionCheck], undefined),
      in: at,
    }),
    ["group"],
    (locale) => ({ group: groupIn(palette, locale) }),
  )
  return command
}

export function isCommand(value: unknown): value is Command {
  return isAction(value) && "palette" in value && isRecord(value.palette)
}
