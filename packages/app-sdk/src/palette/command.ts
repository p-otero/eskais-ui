import type { ActionConfirm } from "../action/action-options.ts"
import type { CheckContext, RunOptions } from "../core/contracts.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { refuse, unavailableError, type Allowed, type Refusal } from "../core/refusal.ts"
import { englishLocale, followAppLocale, packageText, perLocale } from "../i18n/app-locale.ts"
import { refusalIn, resolveText, type Locale, type Text, type TextRefusal } from "../i18n/locale.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { ToneName } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"

export type CommandContext = {
  readonly session: Session | undefined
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
  icon?: unknown
  /** `"mod+shift+a"`: runs it while the palette is mounted, never while typing in a field. */
  shortcut?: string
  /** A refused command shows off, with the reason. */
  can?: (session: Session | undefined) => boolean | Refusal | TextRefusal
  /** Where it's false the palette doesn't list it, and an agent's `run` is refused. */
  visible?: (session: Session | undefined) => boolean
  /** A person confirms first; `true` asks with the label. */
  confirm?: boolean | CommandConfirm
  run: (context: CommandContext) => unknown
}

/** `router` is the one `run` navigates with; `notAllowed` words a rule's bare `false`. */
export type CommandRunOptions = RunOptions & { router?: RouterAdapter | undefined; notAllowed?: string | undefined }

export type Command = {
  readonly id: string
  readonly options: CommandOptions
  readonly label: string
  readonly group: string
  /** `undefined` for a command that runs at once. */
  readonly confirm: ActionConfirm | undefined
  readonly destructive: boolean
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  in(locale: Locale | undefined): Command
  check(context?: CheckContext): Allowed
  visibleFor(context?: CheckContext): boolean
  /** Runs its check first: rejects with an `AppActionRefusedError` when `can` refuses. Asks no one: the palette does. */
  execute(options?: CommandRunOptions): Promise<unknown>
}

function confirmOf(options: CommandOptions, locale: Locale | undefined): ActionConfirm | undefined {
  const given = options.confirm
  if (given === undefined || given === false) return undefined
  const label = resolveText(options.label, locale)
  if (given === true) return { title: label, confirmLabel: label }
  const description = resolveText(given.description, locale)
  const cancelLabel = resolveText(given.cancelLabel, locale)
  return {
    title: resolveText(given.title, locale) ?? label,
    confirmLabel: resolveText(given.confirmLabel, locale) ?? label,
    ...(description === undefined ? {} : { description }),
    ...(given.tone === undefined ? {} : { tone: given.tone }),
    ...(cancelLabel === undefined ? {} : { cancelLabel }),
  }
}

/** An app-wide command for the palette and its shortcut, with a rule and a confirmation like an action's. */
export function defineCommand(options: CommandOptions): Command {
  const { id, confirm } = options
  const visibleFor = (context: CheckContext = {}) => options.visible?.(context.session) ?? true

  const wordsIn = perLocale((locale: Locale) => ({
    label: resolveText(options.label, locale),
    group: resolveText(options.group, locale) ?? packageText("palette.commands", undefined, locale),
    confirm: confirmOf(options, locale),
  }))

  function acts(locale: Locale | undefined) {
    const check = (context: CheckContext = {}): Allowed => {
      if (!visibleFor(context)) return refuse(packageText("palette.notOffered", { id }, locale))
      const answer = refusalIn(options.can?.(context.session), locale) ?? true
      if (answer === true) return true
      return answer === false
        ? refuse(context.notAllowed ?? packageText("palette.commandRefused", { id }, locale))
        : answer
    }
    return {
      locale,
      check,
      execute(given: CommandRunOptions = {}): Promise<unknown> {
        const allowed = check({ session: given.session, notAllowed: given.notAllowed })
        if (allowed !== true) return Promise.reject(unavailableError(id, allowed.reason))
        const context = {
          session: given.session,
          router: given.router,
          signal: given.signal ?? new AbortController().signal,
        }
        return new Promise<unknown>((resolve) => {
          resolve(options.run(context))
        })
      },
    }
  }

  const shared = {
    id,
    options,
    destructive: isRecord(confirm) && confirm.tone === "destructive",
    visibleFor,
  }
  const localized = perLocale((locale: Locale): Command => ({ ...shared, ...wordsIn(locale), ...acts(locale), in: at }))
  function at(locale: Locale | undefined): Command {
    return locale ? localized(locale) : command
  }
  const command = followAppLocale<Command, keyof ReturnType<typeof wordsIn>>(
    { ...shared, ...wordsIn(englishLocale()), ...acts(undefined), in: at },
    ["label", "group", "confirm"],
    wordsIn,
  )
  return command
}

export function isCommand(value: unknown): value is Command {
  return isRecord(value) && isString(value.id) && isFunction(value.visibleFor) && !("scopes" in value)
}
