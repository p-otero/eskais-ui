import { isEditConflictError } from "../concurrency/concurrency.ts"
import { ValueType } from "../core/constants.ts"
import type { Version } from "../core/contracts.ts"
import { classifyError, type AppError } from "../errors/define-errors.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import { refuse, toAllowed, type Allowed } from "../core/refusal.ts"
import { issueText } from "../resource/form-schema.ts"
import { issuePath, type StandardResult, type StandardSchema } from "../resource/schema.ts"
import { onTabMessage, tabChannel, type TabChannelLike } from "../session/tab-channel.ts"
import type { Session } from "../session/session.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Text } from "../i18n/locale.ts"
import { localPreferences, type PreferencesStore } from "../preferences/stores.ts"
import { isCookiePreferences, type CookieReader } from "../preferences/cookie.ts"

export const SettingsScope = { user: "user", app: "app" } as const
export type SettingsScope = (typeof SettingsScope)[keyof typeof SettingsScope]

/** Asked of the session's `can` with `{ resource: "settings", row: id }`. */
export const SettingsAction = { update: "settings.update" } as const
export type SettingsAction = (typeof SettingsAction)[keyof typeof SettingsAction]

/** Stored under `settings.<id>`; worded by the catalog's `settings.<id>.fields`. */
export type SettingsIdentity =
  | { id: string; key?: undefined }
  | {
      /** @deprecated Use `id`. */
      key: string
      id?: undefined
    }

export type SettingsOptions<Values> = SettingsIdentity & {
  /** Checks every write, and a stored value as it's read: a field that fails takes its default. */
  schema: StandardSchema<unknown, Values>
  defaults: Values
  /** Default `localPreferences()`. `cookiePreferences()` lets a Next.js server render the chosen value. */
  storage?: PreferencesStore
  /** Default `SettingsScope.user`. An `app` scope's writes ask the session's `can(SettingsAction.update)`. */
  scope?: SettingsScope
  /** A change shows in the app's other tabs. Default true. */
  crossTab?: boolean
  /** Default the catalog's `settings.<id>.title`. */
  label?: Text
  channel?: TabChannelLike
  /**
   * The stored record's version field, for settings kept as one backend record: a write sends the version it read and
   * takes the one the store answers; a newer one on the server fails it as a `conflict`, which `reload` or
   * `saveAnyway` settles.
   */
  version?: string
}

/** A versioned write that found newer settings on the server. */
export type SettingsConflict<Values> = {
  /** The values the write sent, which `saveAnyway` sends again. */
  mine: Values
  /** The server's settings, when the failure carried them. */
  current: Values | undefined
}

export type SettingsSnapshot<Values> = {
  readonly values: Values
  /** Until then `values` are the defaults, or the server's. */
  readonly loaded: boolean
  readonly saving: boolean
  /** The last write's failure; its change was rolled back. */
  readonly error: AppError | undefined
  /** With `version`, the one the next write sends. */
  readonly version: Version | undefined
  /** With `version`, a write over newer settings until `reload` or `saveAnyway`. */
  readonly conflict: SettingsConflict<Values> | undefined
}

export type SettingsWriteOptions = {
  session?: Session | undefined
  notAllowed?: string
}

export type Settings<Values> = {
  readonly id: string
  /** @deprecated Use `id`. */
  readonly key: string
  readonly options: SettingsOptions<Values>
  readonly scope: SettingsScope
  readonly storage: PreferencesStore
  getSnapshot(): SettingsSnapshot<Values>
  subscribe(listener: () => void): () => void
  /** A field the schema rejects keeps its default. */
  read(raw: unknown): Values
  /** The defaults unless `storage` is `cookiePreferences`. */
  fromCookies(cookies: CookieReader): Values
  load(): Promise<Values>
  check(options?: SettingsWriteOptions): Allowed
  /**
   * Shows the values before the store answers; a failed write puts them back and keeps the error in the snapshot.
   * Refused, with the reason, for a value the schema rejects or a session that may not.
   */
  set(patch: Partial<Values>, options?: SettingsWriteOptions): Promise<Allowed>
  /** `set` for values from outside TypeScript, which the schema checks. */
  apply(input: unknown, options?: SettingsWriteOptions): Promise<Allowed>
  /** Whether `apply(input)` would be accepted, synchronously and without writing. */
  checkApply(input: unknown, options?: SettingsWriteOptions): Allowed
  reset(options?: SettingsWriteOptions): Promise<Allowed>
  /** Reads the server's settings and version again, dropping the conflict and the edit it held. */
  reload(): Promise<Values>
  /** Sends the conflict's values again over the newer version; refused without a conflict. */
  saveAnyway(options?: SettingsWriteOptions): Promise<Allowed>
  /** Browser only. Returns the cleanup. Attached twice, it reads the store and opens the tab channel once. */
  attach(): () => void
}

const channelName = (id: string) => `app-sdk-settings:${id}`

/** `id`, or the deprecated `key`. */
export const settingsIdOf = (identity: SettingsIdentity): string => identity.id ?? identity.key

function synchronous<Values>(result: StandardResult<Values> | Promise<StandardResult<Values>>): StandardResult<Values> {
  if (result instanceof Promise) throw new TypeError("defineSettings needs a schema that validates synchronously.")
  return result
}

export function defineSettings<Values extends object>(options: SettingsOptions<Values>): Settings<Values> {
  const schema = options.schema
  const storage = options.storage ?? localPreferences()
  const scope = options.scope ?? SettingsScope.user
  const id = settingsIdOf(options)
  const storageKey = `settings.${id}`
  const defaults = options.defaults
  const versionField = options.version
  let snapshot: SettingsSnapshot<Values> = {
    values: defaults,
    loaded: false,
    saving: false,
    error: undefined,
    version: undefined,
    conflict: undefined,
  }
  let confirmed = defaults
  let queue: Promise<unknown> = Promise.resolve()
  let channel: TabChannelLike | undefined
  let attached = 0
  let detach: (() => void) | undefined
  const listeners = new Set<() => void>()

  const write = (next: Partial<SettingsSnapshot<Values>>) => {
    snapshot = { ...snapshot, ...next }
    for (const listener of listeners) listener()
  }

  function read(raw: unknown): Values {
    let given: Record<string, unknown> = {
      ...(isRecord(defaults) ? defaults : {}),
      ...(isRecord(raw) ? raw : {}),
    }
    for (;;) {
      const result = synchronous(schema["~standard"].validate(given))
      if (result.issues === undefined) return result.value
      const rejected = new Set(result.issues.map((issue) => issuePath(issue).split(".")[0] ?? ""))
      const fallback: Record<string, unknown> = isRecord(defaults) ? defaults : {}
      const next = Object.fromEntries(
        Object.entries(given).map(([key, value]) => [key, rejected.has(key) ? fallback[key] : value]),
      )
      if (Object.keys(given).every((key) => next[key] === given[key])) return defaults
      given = next
    }
  }

  const versionOf = (stored: unknown): Version | undefined => {
    if (versionField === undefined || !isRecord(stored)) return undefined
    const value = stored[versionField]
    return isString(value) || isNumber(value) ? value : undefined
  }

  const stamped = (values: Values) =>
    versionField === undefined ? values : { ...values, [versionField]: snapshot.version }

  const loadSync = () => {
    if (snapshot.loaded || snapshot.saving || typeof window === ValueType.undefined) return
    const stored = storage.get(storageKey)
    if (stored instanceof Promise) return
    confirmed = read(stored)
    snapshot = {
      ...snapshot,
      values: confirmed,
      loaded: true,
      version: versionOf(stored),
    }
  }

  function failed(failure: AppError, next: Values): Partial<SettingsSnapshot<Values>> {
    if (versionField === undefined || !isEditConflictError(failure, true)) return { error: failure }
    const current = failure.current === undefined ? undefined : read(failure.current)
    const newer = versionOf(failure.current)
    return {
      error: failure,
      conflict: { mine: next, current },
      ...(newer === undefined ? {} : { version: newer }),
    }
  }

  function check(given: SettingsWriteOptions = {}): Allowed {
    if (scope !== SettingsScope.app || !given.session) return true
    return toAllowed(
      given.session.can(SettingsAction.update, {
        resource: "settings",
        row: id,
      }),
      given.notAllowed ?? "",
    )
  }

  function resolve(input: unknown, given: SettingsWriteOptions): Allowed | { next: Values } {
    const allowed = check(given)
    if (allowed !== true) return allowed
    if (!isRecord(input)) return refuse("settings take a record of values")
    loadSync()
    const result = synchronous(schema["~standard"].validate({ ...snapshot.values, ...input }))
    return result.issues === undefined ? { next: result.value } : refuse(issueText(result.issues))
  }

  async function apply(input: unknown, given: SettingsWriteOptions = {}): Promise<Allowed> {
    const resolved = resolve(input, given)
    if (!isRecord(resolved) || !("next" in resolved)) return resolved
    const next = resolved.next
    write({
      values: next,
      saving: true,
      error: undefined,
      conflict: undefined,
    })
    const stored = queue.then(() => storage.set(storageKey, stamped(next)))
    queue = stored.catch(() => undefined)
    try {
      const answer: unknown = await stored
      confirmed = next
      const version = versionOf(answer) ?? snapshot.version
      channel?.post({ values: next, version })
      write(snapshot.values === next ? { saving: false, version } : { version })
      return true
    } catch (error) {
      const failure = classifyError(error, undefined)
      const settled = failed(failure, next)
      write(snapshot.values === next ? { values: confirmed, saving: false, ...settled } : settled)
      return refuse(failure.message)
    }
  }

  async function load() {
    const stored = await storage.get(storageKey)
    confirmed = read(stored)
    write({ values: confirmed, loaded: true, version: versionOf(stored) })
    return confirmed
  }

  return {
    id,
    key: id,
    options,
    scope,
    storage,
    getSnapshot() {
      loadSync()
      return snapshot
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    read,
    fromCookies: (cookies) => read(isCookiePreferences(storage) ? storage.read(cookies, storageKey) : undefined),
    load,
    async reload() {
      const values = await load()
      write({ conflict: undefined, error: undefined })
      return values
    },
    async saveAnyway(given = {}) {
      const conflict = snapshot.conflict
      if (!conflict) return refuse(packageText("editConflict.noConflict"))
      if (conflict.current === undefined) write({ version: versionOf(await storage.get(storageKey)) })
      return apply(conflict.mine, given)
    },
    check,
    checkApply(input, given = {}) {
      const resolved = resolve(input, given)
      return isRecord(resolved) && "next" in resolved ? true : resolved
    },
    apply,
    set: apply,
    reset: (given) => apply(defaults, given),
    attach() {
      attached += 1
      if (attached === 1) detach = start()
      let done = false
      return () => {
        if (done) return
        done = true
        attached -= 1
        if (attached > 0) return
        detach?.()
        detach = undefined
      }
    },
  }

  function start() {
    let active = true
    void Promise.resolve(storage.get(storageKey)).then(
      (stored) => {
        if (!active || snapshot.saving) return
        confirmed = read(stored)
        write({ values: confirmed, loaded: true, version: versionOf(stored) })
      },
      (error: unknown) => {
        if (active) write({ loaded: true, error: classifyError(error, undefined) })
      },
    )
    if (options.crossTab !== false) channel = options.channel ?? tabChannel(channelName(id))
    const off =
      channel &&
      onTabMessage(channel, (message) => {
        if (!isRecord(message) || snapshot.saving) return
        confirmed = read(message.values)
        const version = versionOf({ [versionField ?? ""]: message.version })
        write({
          values: confirmed,
          loaded: true,
          error: undefined,
          ...(version === undefined ? {} : { version }),
        })
      })
    return () => {
      active = false
      off?.()
      if (!options.channel) channel?.close()
      channel = undefined
    }
  }
}
