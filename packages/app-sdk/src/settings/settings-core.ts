import {
  canContextOf,
  canDecision,
  withheldDecision,
  type CanAnswer,
  type CanContext,
} from "../permissions/permissions.ts"
import { ValueType } from "../core/constants.ts"
import type { Version } from "../core/contracts.ts"
import type { AppError } from "../errors/define-errors.ts"
import { isNumber, isRecord, isString } from "../core/guards.ts"
import { allowedDecision, type Decision, deniedDecision, isAllowed } from "../core/decision.ts"
import { issuePath, type StandardResult, type StandardSchema } from "../resource/schema.ts"
import { tabChannel, type TabChannel } from "../session/tab-channel.ts"
import type { Session } from "../session/session.ts"
import type { Text } from "../i18n/locale.ts"
import { localPreferences, type PreferencesStore } from "../preferences/stores.ts"
import { isCookiePreferences, type CookieReader } from "../preferences/cookie.ts"
import { bodyTools } from "../field/body-of.ts"
import type { SettingsKit } from "./settings-kit-types.ts"
import type { Fields } from "../field/field.ts"

export const SettingsScope = { user: "user", app: "app" } as const
export type SettingsScope = (typeof SettingsScope)[keyof typeof SettingsScope]

export type SettingsOptions<Values> = {
  /** Stored under `settings.<id>`; worded by the catalog's `settings.<id>.fields`. */
  id: string
  /** Checks every write, and a stored value as it's read: a field that fails takes its default. */
  schema: StandardSchema<unknown, Values>
  defaults: Values
  /** The field functions `defineSettings` was given. */
  readonly inputFields?: Fields
  /** Default `localPreferences()`. `cookiePreferences()` lets a Next.js server render the chosen value. */
  storage?: PreferencesStore
  /** Default `SettingsScope.user`. An `app` scope's writes ask `can`. */
  scope?: SettingsScope
  /** Whether the person may change app-scoped settings: `({ has }) => has(Permission.settingsUpdate)`. Everyone without it. */
  can?: ((context: CanContext) => CanAnswer) | undefined
  /** A change shows in the app's other tabs. Default true. */
  crossTab?: boolean
  /** Default the catalog's `settings.<id>.title`. */
  label?: Text
  channel?: TabChannel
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
  readonly isPending: boolean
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
  check(options?: SettingsWriteOptions): Decision
  /**
   * Shows the values before the store answers; a failed write puts them back and keeps the error in the snapshot.
   * Refused, with the reason, for a value the schema rejects or a session that may not.
   */
  set(patch: Partial<Values>, options?: SettingsWriteOptions): Promise<Decision>
  /** `set` for values from outside TypeScript, which the schema checks. */
  apply(input: unknown, options?: SettingsWriteOptions): Promise<Decision>
  /** Whether `apply(input)` would be accepted, synchronously and without writing. */
  checkApply(input: unknown, options?: SettingsWriteOptions): Decision
  reset(options?: SettingsWriteOptions): Promise<Decision>
  /** Reads the server's settings and version again, dropping the conflict and the edit it held. */
  reload(): Promise<Values>
  /** Sends the conflict's values again over the newer version; refused without a conflict. */
  saveAnyway(options?: SettingsWriteOptions): Promise<Decision>
  /** Browser only. Returns the cleanup. Attached twice, it reads the store and opens the tab channel once. */
  attach(): () => void
}

const channelName = (id: string) => `app-sdk-settings:${id}`

function synchronous<Values>(result: StandardResult<Values> | Promise<StandardResult<Values>>): StandardResult<Values> {
  if (result instanceof Promise) throw new TypeError("defineSettings needs a schema that validates synchronously.")
  return result
}

/** `defineSettings` with its texts and error classification from `kit`, which a light entry loads when first asked. */
export function createSettings<Values extends object>(
  options: SettingsOptions<Values>,
  kit: SettingsKit,
): Settings<Values> {
  const schema = options.schema
  const storage = options.storage ?? localPreferences()
  const scope = options.scope ?? SettingsScope.user
  const { id } = options
  const storageKey = `settings.${id}`
  const defaults = options.defaults
  const versionField = options.version
  let snapshot: SettingsSnapshot<Values> = {
    values: defaults,
    loaded: false,
    isPending: false,
    error: undefined,
    version: undefined,
    conflict: undefined,
  }
  let confirmed = defaults
  let queue: Promise<unknown> = Promise.resolve()
  let channel: TabChannel | undefined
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
    if (snapshot.loaded || snapshot.isPending || typeof window === ValueType.undefined) return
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
    if (versionField === undefined || !kit.isEditConflict(failure)) return { error: failure }
    const current = failure.current === undefined ? undefined : read(failure.current)
    const newer = versionOf(failure.current)
    return {
      error: failure,
      conflict: { mine: next, current },
      ...(newer === undefined ? {} : { version: newer }),
    }
  }

  function check(given: SettingsWriteOptions = {}): Decision {
    if (scope !== SettingsScope.app || options.can === undefined) return allowedDecision()
    const withheld = withheldDecision(given.session)
    if (withheld !== undefined) return withheld
    const answer = options.can(canContextOf(given.session))
    const refusal = given.notAllowed ?? ""
    return canDecision(answer, { notAllowed: refusal, rule: `settings.${id}:can`, hidden: refusal })
  }

  function sent(input: Readonly<Record<string, unknown>>) {
    if (options.inputFields === undefined) return input
    const { asked, fields } = bodyTools()
    return asked(fields(options.inputFields, undefined), input, { saved: snapshot.values }).values
  }

  function resolve(input: unknown, given: SettingsWriteOptions): Decision | { next: Values } {
    const allowed = check(given)
    if (!isAllowed(allowed)) return allowed
    if (!isRecord(input)) return deniedDecision("settings take a record of values")
    loadSync()
    const result = synchronous(schema["~standard"].validate({ ...snapshot.values, ...sent(input) }))
    return result.issues === undefined ? { next: result.value } : deniedDecision(kit.issues(result.issues))
  }

  async function apply(input: unknown, given: SettingsWriteOptions = {}): Promise<Decision> {
    const resolved = resolve(input, given)
    if (!isRecord(resolved) || !("next" in resolved)) return resolved
    const next = resolved.next
    write({
      values: next,
      isPending: true,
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
      write(snapshot.values === next ? { isPending: false, version } : { version })
      return allowedDecision()
    } catch (error) {
      const failure = await kit.classify(error)
      const settled = failed(failure, next)
      write(snapshot.values === next ? { values: confirmed, isPending: false, ...settled } : settled)
      return deniedDecision(failure.message)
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
      if (!conflict) {
        const words = kit.ready()
        return deniedDecision((await words).text("editConflict.noConflict"))
      }
      if (conflict.current === undefined) write({ version: versionOf(await storage.get(storageKey)) })
      return apply(conflict.mine, given)
    },
    check,
    checkApply(input, given = {}) {
      const resolved = resolve(input, given)
      return isRecord(resolved) && "next" in resolved ? allowedDecision() : resolved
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
        if (!active || snapshot.isPending) return
        confirmed = read(stored)
        write({ values: confirmed, loaded: true, version: versionOf(stored) })
      },
      async (error: unknown) => {
        const failure = await kit.classify(error)
        if (active) write({ loaded: true, error: failure })
      },
    )
    if (options.crossTab !== false) channel = options.channel ?? tabChannel(channelName(id))
    const off =
      channel &&
      channel.onMessage((message) => {
        if (!isRecord(message) || snapshot.isPending) return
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
