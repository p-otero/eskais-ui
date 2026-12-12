import { isFunction, isRecord, isString } from "../core/guards.ts"
import { warnInDevelopment } from "../navigation/shortcuts.ts"
import { defineLocale, type Catalog, type Locale, type MessagesInput } from "./define-locale.ts"
import { checkMessage, messageArguments } from "./format.ts"

/**
 * Why an override was left out: `unknownKey`, no base message has its key; `syntax`, it isn't valid ICU MessageFormat;
 * `placeholders`, its arguments differ from the base message's; `notText`, its value isn't a string; `loadFailed`, the
 * loader threw, so the whole catalog fell back to the base.
 */
export const OverrideIssueCode = {
  unknownKey: "unknown-key",
  syntax: "invalid-syntax",
  placeholders: "placeholders",
  notText: "not-text",
  loadFailed: "load-failed",
} as const
export type OverrideIssueCode = (typeof OverrideIssueCode)[keyof typeof OverrideIssueCode]

export type OverrideIssue = {
  readonly tenant: string
  /** The locale's code. */
  readonly locale: string
  /** Empty for `loadFailed`. */
  readonly key: string
  readonly code: OverrideIssueCode
  /** The base message's arguments, sorted. */
  readonly expected: readonly string[]
  /** The override's arguments, sorted; empty when it couldn't be read. */
  readonly found: readonly string[]
  readonly message: string
}

/** A tenant's or app's overrides: `MessagesInput` nesting (`{ resources: { orders: { one: "Pedido" } } }`) or flat keys. */
export type TenantCatalog = MessagesInput | Catalog | Readonly<Record<string, unknown>>

export type TenantMessagesLoader = (
  tenant: string,
  locale: string,
) => TenantCatalog | undefined | Promise<TenantCatalog | undefined>

/** A `Locale` with a tenant's overrides over its base. */
export type TenantLocale = Locale & {
  readonly tenant: string
  /** The overrides it took, by flat key: plain data a server render passes to `useTenantLocale`'s `initial`. */
  readonly overrides: Readonly<Record<string, string>>
  /** The overrides it left out, and why. */
  readonly issues: readonly OverrideIssue[]
}

export type TenantMessagesOptions = {
  /** A tenant's overrides in a locale: from a table, a CMS, a file per tenant. `undefined` for none. */
  load: TenantMessagesLoader
  /** In ms, how long a loaded catalog serves before the next `locale` loads it again. Default: until `invalidate`. */
  ttl?: number | undefined
  /** Throw an `OverrideError` on the first invalid override instead of leaving it out. */
  strict?: boolean | undefined
  /** Each override left out; a development build also warns in the console. */
  onReject?: ((issue: OverrideIssue) => void) | undefined
  /** Default `Date.now`. */
  now?: (() => number) | undefined
}

export type TenantMessages = {
  /** `base` with `tenant`'s overrides in `base.code`, loaded once per tenant and code and shared by concurrent calls. */
  locale(tenant: string, base: Locale): Promise<TenantLocale>
  /** What `locale` resolves to, when the catalog is already loaded; `undefined` before. */
  peek(tenant: string, base: Locale): TenantLocale | undefined
  /** Uses `overrides` (a server render's `TenantLocale.overrides`) for `tenant` in locale `code` until it's loaded or invalidated. */
  prime(tenant: string, code: string, overrides: TenantCatalog): void
  /** Forgets the loaded catalogs: all of them, a tenant's, or a tenant's in one locale. */
  invalidate(tenant?: string, code?: string): void
  /** Called after a load, a prime or an invalidation. */
  subscribe(listener: () => void): () => void
}

/** Thrown in `strict` mode for an invalid override. */
export class OverrideError extends Error {
  readonly issue: OverrideIssue
  constructor(issue: OverrideIssue) {
    super(issue.message)
    this.name = "OverrideError"
    this.issue = issue
  }
}

type Entry = {
  catalog: ReadonlyMap<string, unknown> | undefined
  loading: Promise<void> | undefined
  at: number
  built: WeakMap<Locale, TenantLocale>
}

function flatten(value: unknown, prefix: string, into: Map<string, unknown>): Map<string, unknown> {
  if (!isRecord(value)) return into
  for (const [key, entry] of Object.entries(value)) {
    const path = prefix === "" ? key : `${prefix}.${key}`
    if (isRecord(entry)) flatten(entry, path, into)
    else into.set(path, entry)
  }
  return into
}

function argumentsOf(message: string): readonly string[] | undefined {
  try {
    return messageArguments(message)
  } catch {
    return undefined
  }
}

const sameList = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((item, index) => item === right[index])

const braces = (names: readonly string[]) => names.map((name) => `{${name}}`).join(", ")

function placeholderMessage(where: string, expected: readonly string[], found: readonly string[]) {
  const dropped = expected.filter((name) => !found.includes(name))
  const added = found.filter((name) => !expected.includes(name))
  const parts = [
    ...(dropped.length > 0 ? [`drops ${braces(dropped)}`] : []),
    ...(added.length > 0 ? [`adds ${braces(added)}`] : []),
  ]
  return `${where} ${parts.join(" and ")}; the base message is used.`
}

type Check = { accepted: Record<string, string>; issues: OverrideIssue[] }

function checkCatalog(tenant: string, base: Locale, catalog: ReadonlyMap<string, unknown>): Check {
  const accepted: Record<string, string> = {}
  const issues: OverrideIssue[] = []
  const locale = base.code
  for (const [key, value] of catalog) {
    const where = `Tenant "${tenant}" override of "${key}" in ${locale}`
    const issue = (
      code: OverrideIssueCode,
      message: string,
      expected: readonly string[] = [],
      found: readonly string[] = [],
    ) => {
      issues.push({ tenant, locale, key, code, expected, found, message })
    }
    if (!isString(value)) {
      issue(OverrideIssueCode.notText, `${where} isn't text; the base message is used.`)
      continue
    }
    if (!base.has(key)) {
      issue(OverrideIssueCode.unknownKey, `${where} names no message of the base catalog; it's left out.`)
      continue
    }
    const found = argumentsOf(value)
    const source = base.source?.(key)
    const expected = source === undefined ? undefined : argumentsOf(source)
    if (found === undefined) {
      let reason = "isn't valid ICU MessageFormat"
      try {
        checkMessage(value)
      } catch (error) {
        if (error instanceof Error) reason = `isn't valid ICU MessageFormat: ${error.message}`
      }
      issue(OverrideIssueCode.syntax, `${where} ${reason}; the base message is used.`, expected ?? [])
      continue
    }
    if (expected !== undefined && !sameList(expected, found)) {
      issue(OverrideIssueCode.placeholders, placeholderMessage(where, expected, found), expected, found)
      continue
    }
    accepted[key] = value
  }
  return { accepted, issues }
}

function tenantLocaleOf(
  tenant: string,
  base: Locale,
  accepted: Readonly<Record<string, string>>,
  issues: readonly OverrideIssue[],
): TenantLocale {
  const merged = Object.keys(accepted).length === 0 ? base : defineLocale(base.code, { base, messages: accepted })
  return Object.freeze({
    ...merged,
    tenant,
    overrides: Object.freeze({ ...accepted }),
    issues: Object.freeze(issues),
  })
}

const keyOf = (tenant: string, locale: string) => `${tenant}\u0000${locale}`

/**
 * Per-tenant overrides of catalog strings, merged over a base `Locale` (the shipped catalog and the app's messages).
 * Each override must name a message the base has and keep its ICU arguments: one that drops or adds a placeholder, or
 * doesn't parse, is left out (`issues`, `onReject`, a console warning in development) and the base message shows. A
 * loader that throws serves the base and is asked again next time. Catalogs are cached per tenant and locale.
 */
export function tenantMessages(options: TenantMessagesOptions): TenantMessages {
  const entries = new Map<string, Entry>()
  const listeners = new Set<() => void>()
  const now = options.now ?? Date.now

  const notify = () => {
    for (const listener of listeners) listener()
  }

  function report(issue: OverrideIssue) {
    if (options.strict === true) throw new OverrideError(issue)
    options.onReject?.(issue)
    warnInDevelopment(issue.message)
  }

  const fresh = (entry: Entry) => options.ttl === undefined || now() - entry.at < options.ttl

  function build(tenant: string, base: Locale, entry: Entry): TenantLocale {
    const known = entry.built.get(base)
    if (known) return known
    const { accepted, issues } = checkCatalog(tenant, base, entry.catalog ?? new Map())
    for (const issue of issues) report(issue)
    const made = tenantLocaleOf(tenant, base, accepted, issues)
    entry.built.set(base, made)
    return made
  }

  function entryOf(key: string): Entry {
    const known = entries.get(key)
    if (known) return known
    const made: Entry = {
      catalog: undefined,
      loading: undefined,
      at: 0,
      built: new WeakMap(),
    }
    entries.set(key, made)
    return made
  }

  function load(tenant: string, locale: string, entry: Entry): Promise<void> {
    entry.loading ??= (async () => {
      try {
        const catalog = await options.load(tenant, locale)
        if (entries.get(keyOf(tenant, locale)) !== entry) return
        entry.catalog = flatten(catalog, "", new Map())
        entry.at = now()
        entry.built = new WeakMap()
        notify()
      } finally {
        entry.loading = undefined
      }
    })()
    return entry.loading
  }

  return {
    async locale(tenant, base) {
      const key = keyOf(tenant, base.code)
      const entry = entryOf(key)
      if (entry.catalog === undefined || !fresh(entry)) {
        try {
          await load(tenant, base.code, entry)
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          const issue: OverrideIssue = {
            tenant,
            locale: base.code,
            key: "",
            code: OverrideIssueCode.loadFailed,
            expected: [],
            found: [],
            message: `Tenant "${tenant}" messages in ${base.code} failed to load (${reason}); the base catalog is used.`,
          }
          if (entry.catalog !== undefined) return build(tenant, base, entry)
          report(issue)
          return tenantLocaleOf(tenant, base, {}, [issue])
        }
      }
      return build(tenant, base, entries.get(key) ?? entry)
    },
    peek(tenant, base) {
      const entry = entries.get(keyOf(tenant, base.code))
      return entry?.catalog === undefined ? undefined : build(tenant, base, entry)
    },
    prime(tenant, code, overrides) {
      const entry = entryOf(keyOf(tenant, code))
      if (entry.catalog !== undefined) return
      entry.catalog = flatten(overrides, "", new Map())
      entry.at = now()
      entry.built = new WeakMap()
      notify()
    },
    invalidate(tenant, code) {
      for (const key of entries.keys()) {
        const [own, ownCode] = key.split("\u0000")
        if ((tenant === undefined || own === tenant) && (code === undefined || ownCode === code)) entries.delete(key)
      }
      notify()
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** Whether `value` is a `tenantMessages(…)`, not its loader. */
export function isTenantMessages(value: unknown): value is TenantMessages {
  return isRecord(value) && isFunction(value.locale) && isFunction(value.peek)
}
