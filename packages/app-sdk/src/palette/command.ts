import type { CheckContext, RunOptions } from "../core/contracts.ts"
import { refuse, unavailableError, type Allowed, type Refusal } from "../core/refusal.ts"
import { refusalIn, resolveText, type Locale, type Text, type TextRefusal } from "../i18n/locale.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Session } from "../session/session.ts"

/** How a palette shows a command its `when` refuses: off, with the reason (`disable`, the default), or not at all. */
export const CommandRefused = { disable: "disable", hide: "hide" } as const
export type CommandRefused = (typeof CommandRefused)[keyof typeof CommandRefused]

export type CommandContext = {
  readonly session: Session | undefined
  readonly router: RouterAdapter | undefined
  readonly signal: AbortSignal
}

export type CommandConfirm = {
  title: Text
  description?: Text | undefined
  /** The command's label by default. */
  confirmLabel?: Text | undefined
}

export type CommandOptions = {
  /** Stable: the palette's value, the agents' `run` id and the shortcut's id. */
  id: string
  /** `msg("commands.archiveDone")`. */
  label: Text
  /** The palette's group; "Actions" by default. */
  group?: Text | undefined
  keywords?: readonly string[] | undefined
  icon?: unknown
  /** `"mod+shift+a"`: runs it while the palette is mounted, never while typing in a field. */
  shortcut?: string | undefined
  when?: ((session: Session | undefined) => boolean | Refusal | TextRefusal) | undefined
  /** Default `CommandRefused.disable`. */
  refused?: CommandRefused | undefined
  /** A person confirms first. `true` asks with the label. */
  confirm?: boolean | CommandConfirm | undefined
  /** Confirms in the destructive tone, and an agent's run waits for a person's approval (`data-agent-confirm`). */
  destructive?: boolean | undefined
  run: (context: CommandContext) => unknown
}

export type CommandRunOptions = RunOptions & { router?: RouterAdapter | undefined; notAllowed?: string | undefined }

export type ResolvedConfirm = { title: string; description: string | undefined; confirmLabel: string }

export type Command = {
  readonly id: string
  readonly options: CommandOptions
  readonly destructive: boolean
  readonly shortcut: string | undefined
  /** In the app's language unless given a `locale`. */
  label(locale?: Locale): string
  group(locale?: Locale): string | undefined
  /** `undefined` for a command that runs at once. */
  confirm(locale?: Locale): ResolvedConfirm | undefined
  check(context?: CheckContext): Allowed
  /** Whether a palette lists it: a refused command with `refused: hide` isn't. */
  listed(context?: CheckContext): boolean
  /** Runs its check first: rejects with an `AppActionRefusedError` when `when` refuses. Asks no one: the palette does. */
  execute(options?: CommandRunOptions): Promise<unknown>
}

export type AnyCommand = Command

/** An app-wide command for the palette and its shortcut, with a rule, a confirmation and a destructive tone. */
export function defineCommand(options: CommandOptions): Command {
  const id = options.id
  const label = (locale?: Locale) => resolveText(options.label, locale)
  function check(context: CheckContext = {}): Allowed {
    const answer = refusalIn(options.when?.(context.session)) ?? true
    if (answer === true) return true
    return answer === false ? refuse(context.notAllowed ?? `the command "${id}" isn't available here`) : answer
  }
  return {
    id,
    options,
    destructive: options.destructive === true,
    shortcut: options.shortcut,
    label,
    group: (locale) => resolveText(options.group, locale),
    confirm(locale) {
      const given = options.confirm
      if (given === undefined || given === false) return undefined
      if (given === true) return { title: label(locale), description: undefined, confirmLabel: label(locale) }
      return {
        title: resolveText(given.title, locale),
        description: resolveText(given.description, locale),
        confirmLabel: resolveText(given.confirmLabel, locale) ?? label(locale),
      }
    },
    check,
    listed: (context) => options.refused !== CommandRefused.hide || check(context) === true,
    execute(given = {}) {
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
