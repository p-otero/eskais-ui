import { ValueType } from "../core/constants.ts"
import { toServiceError, type ServiceError } from "../core/errors.ts"
import { isRecord } from "../core/guards.ts"
import { refuse, toAllowed, type Allowed } from "../core/refusal.ts"
import { issueText } from "../resource/form-schema.ts"
import { issuePath, type StandardResult, type StandardSchema } from "../resource/schema.ts"
import { tabChannel, type TabChannel } from "../session/tab-channel.ts"
import type { Session } from "../session/session.ts"
import type { Text } from "../i18n/locale.ts"
import { localPreferences, type PreferencesStore } from "../preferences/stores.ts"
import { isCookiePreferences, type CookieReader } from "../preferences/cookie.ts"

/** Whose settings they are: the person's own, or the whole app's, which only some may change. */
export const SettingsScope = { user: "user", app: "app" } as const
export type SettingsScope = (typeof SettingsScope)[keyof typeof SettingsScope]

/** What the session's `can` is asked before an app-wide setting changes, with `{ resource: "settings", row: key }`. */
export const SettingsAction = { update: "settings.update" } as const
export type SettingsAction = (typeof SettingsAction)[keyof typeof SettingsAction]

export type SettingsOptions<Values> = {
  /** Where they're stored (`settings.<key>`) and their catalog's place (`settings.<key>.fields`). */
  key: string
  /** Validates every write, and a stored value as it's read: a field that fails takes its default. */
  schema: StandardSchema<unknown, Values>
  defaults: Values
  /**
   * A `PreferencesStore`: `localPreferences()` (the default), `cookiePreferences()` so a Next.js server renders the
   * chosen value, `servicePreferences(service)` on your server, or the `DataLayer`'s own `preferences`.
   */
  storage?: PreferencesStore
  /** Default `SettingsScope.user`. An `app` scope's writes ask the session's `can(SettingsAction.update)`. */
  scope?: SettingsScope
  /** A change in one tab shows in the others. Default true. */
  crossTab?: boolean
  /** The screen's title, for `settingsItem` and `NavSettings`. Default the catalog's `settings.<key>.title`. */
  label?: Text
  /** For tests: the channel to the other tabs. */
  channel?: TabChannel
}

export type SettingsSnapshot<Values> = {
  readonly values: Values
  /** Whether the stored values have been read. Until then `values` are the defaults (or the server's). */
  readonly loaded: boolean
  /** Whether a write is on its way to the store. */
  readonly saving: boolean
  /** Why the last write failed; its change was rolled back. */
  readonly error: ServiceError | undefined
}

export type SettingsWriteOptions = { session?: Session | undefined; notAllowed?: string }

export type Settings<Values> = {
  readonly key: string
  readonly options: SettingsOptions<Values>
  readonly scope: SettingsScope
  readonly storage: PreferencesStore
  getSnapshot(): SettingsSnapshot<Values>
  subscribe(listener: () => void): () => void
  /** Stored values over the defaults; a field the schema rejects keeps its default. */
  read(raw: unknown): Values
  /** The values in `cookies`, for a server component, when `storage` is `cookiePreferences`; else the defaults. */
  fromCookies(cookies: CookieReader): Values
  load(): Promise<Values>
  /** Whether the session may change them. */
  check(options?: SettingsWriteOptions): Allowed
  /**
   * Changes some values at once, before the store answers; a failed write puts them back and keeps the error in the
   * snapshot. Refused, with the reason, for a value the schema rejects or a session that may not.
   */
  set(patch: Partial<Values>, options?: SettingsWriteOptions): Promise<Allowed>
  /** `set` for values from outside TypeScript (a form, an agent): a record the schema checks. */
  apply(input: unknown, options?: SettingsWriteOptions): Promise<Allowed>
  /** Whether `apply(input)` would be accepted, without writing: the permission and the schema, synchronously. */
  checkApply(input: unknown, options?: SettingsWriteOptions): Allowed
  reset(options?: SettingsWriteOptions): Promise<Allowed>
  /** Reads the stored values and follows the other tabs. Returns the cleanup; browser only. */
  attach(): () => void
}

const channelName = (key: string) => `app-sdk-settings:${key}`

function synchronous<Values>(result: StandardResult<Values> | Promise<StandardResult<Values>>): StandardResult<Values> {
  if (result instanceof Promise) throw new TypeError("defineSettings needs a schema that validates synchronously.")
  return result
}

/**
 * Typed preferences with defaults: `defineSettings({ key: "appearance", schema, defaults })`. `useSettings` reads and
 * writes them; `NavSettings` draws their screen from the schema.
 */
export function defineSettings<Values extends object>(options: SettingsOptions<Values>): Settings<Values> {
  const schema = options.schema
  const storage = options.storage ?? localPreferences()
  const scope = options.scope ?? SettingsScope.user
  const storageKey = `settings.${options.key}`
  const defaults = options.defaults
  let snapshot: SettingsSnapshot<Values> = { values: defaults, loaded: false, saving: false, error: undefined }
  let confirmed = defaults
  let queue: Promise<unknown> = Promise.resolve()
  let channel: TabChannel | undefined
  const listeners = new Set<() => void>()

  const write = (next: Partial<SettingsSnapshot<Values>>) => {
    snapshot = { ...snapshot, ...next }
    for (const listener of listeners) listener()
  }

  function read(raw: unknown): Values {
    let given: Record<string, unknown> = { ...(isRecord(defaults) ? defaults : {}), ...(isRecord(raw) ? raw : {}) }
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

  const loadSync = () => {
    if (snapshot.loaded || snapshot.saving || typeof window === ValueType.undefined) return
    const stored = storage.get(storageKey)
    if (stored instanceof Promise) return
    confirmed = read(stored)
    snapshot = { ...snapshot, values: confirmed, loaded: true }
  }

  function check(given: SettingsWriteOptions = {}): Allowed {
    if (scope !== SettingsScope.app || !given.session) return true
    return toAllowed(
      given.session.can(SettingsAction.update, { resource: "settings", row: options.key }),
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
    write({ values: next, saving: true, error: undefined })
    const stored = queue.then(() => storage.set(storageKey, next))
    queue = stored.catch(() => undefined)
    try {
      await stored
      confirmed = next
      channel?.post({ values: next })
      if (snapshot.values === next) write({ saving: false })
      return true
    } catch (error) {
      const failure = toServiceError(error)
      write(snapshot.values === next ? { values: confirmed, saving: false, error: failure } : { error: failure })
      return refuse(failure.message)
    }
  }

  return {
    key: options.key,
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
    async load() {
      confirmed = read(await storage.get(storageKey))
      write({ values: confirmed, loaded: true })
      return confirmed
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
      let active = true
      void Promise.resolve(storage.get(storageKey)).then(
        (stored) => {
          if (!active || snapshot.saving) return
          confirmed = read(stored)
          write({ values: confirmed, loaded: true })
        },
        (error: unknown) => {
          if (active) write({ loaded: true, error: toServiceError(error) })
        },
      )
      if (options.crossTab !== false) channel = options.channel ?? tabChannel(channelName(options.key))
      const off = channel?.subscribe((message) => {
        if (!isRecord(message) || snapshot.saving) return
        confirmed = read(message.values)
        write({ values: confirmed, loaded: true, error: undefined })
      })
      return () => {
        active = false
        off?.()
        if (!options.channel) channel?.close()
        channel = undefined
      }
    },
  }
}
