import { safeNextPath } from "../backend/next-path.ts"
import type { CallContext } from "../core/contracts.ts"
import { refuse, toAllowed, type Allowed, type Refusal } from "../core/refusal.ts"
import { isString } from "../core/guards.ts"
import { packageText } from "../i18n/app-locale.ts"
import { refusalIn, type Locale, type TextRefusal } from "../i18n/locale.ts"
import {
  isTenantMessages,
  tenantMessages,
  type TenantLocale,
  type TenantMessages,
  type TenantMessagesLoader,
} from "../i18n/tenant-messages.ts"
import { tenantOf } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { actAs, type ActAsOptions, type AgentIdentity } from "../session/actor.ts"

/**
 * Where the active tenant lives: `path`, a segment (`/t/acme/orders`); `subdomain`, the host's first label
 * (`acme.example.com`); `session`, only the session (a cookie, a header, the auth provider's active organization),
 * which the URL never names.
 */
export const TenantLocation = { path: "path", subdomain: "subdomain", session: "in-session" } as const
export type TenantLocation = (typeof TenantLocation)[keyof typeof TenantLocation]

/**
 * How a service tells the backend which tenant a request is for: `header`, `X-Tenant-Id` by default; `path`, a
 * `{tenant}` placeholder in the service's base or paths (`/api/t/{tenant}/orders`); `query`, a `tenant` parameter.
 */
export const TenantTransport = { header: "header", path: "path", query: "query" } as const
export type TenantTransport = (typeof TenantTransport)[keyof typeof TenantTransport]

/**
 * Where a switch lands: `home`, the tenant's `home`, since the page shown may be a record the other tenant doesn't
 * have; `samePage`, the same page in the other tenant without its query or hash, which name the other tenant's rows.
 */
export const TenantLanding = { home: "home", samePage: "same-page" } as const
export type TenantLanding = (typeof TenantLanding)[keyof typeof TenantLanding]

export type TenantPlace =
  | {
      readonly kind: typeof TenantLocation.path
      /** The segment before the tenant's: `t` by default, `""` for `/acme/orders`. */
      readonly prefix?: string | undefined
    }
  | {
      readonly kind: typeof TenantLocation.subdomain
      /** The domain under which each tenant has its label: `example.com`. */
      readonly root: string
      /** Labels that are never a tenant. Default `www`. */
      readonly reserved?: readonly string[] | undefined
    }
  | {
      readonly kind: typeof TenantLocation.session
      /** A cookie a server reads it from, when the session doesn't carry it. */
      readonly cookie?: string | undefined
      /** A header a server reads it from, when the session doesn't carry it. */
      readonly header?: string | undefined
    }

export type TenantSend =
  | { readonly transport: typeof TenantTransport.header; readonly name?: string | undefined }
  | { readonly transport: typeof TenantTransport.path; readonly placeholder?: string | undefined }
  | { readonly transport: typeof TenantTransport.query; readonly name?: string | undefined }

/** One of the user's tenants. */
export type TenantRecord = {
  readonly id: string
  readonly name: string
  /** The user's role in it, as the switcher shows it. */
  readonly role?: string | undefined
  /** An image for the switcher; the initials show without it. */
  readonly logo?: string | undefined
}

export type TenantInput = { name: string; slug?: string | undefined }

export type TenantAnswer = boolean | Refusal | TextRefusal

/** A pending invitation to the active tenant, as `InvitationPanel` lists it. */
export type TenantInvitation = {
  id: string
  role?: string
  createdBy: string
  expiresAt: string | number | Date
  invitee?: string
}

export type TenantInvitationLink = { id: string; url: string; expiresAt: string | number | Date }

export type TenantInvitations<Values = undefined> = {
  list(tenant: string, context: CallContext): Promise<readonly TenantInvitation[]>
  create(
    tenant: string,
    request: { role: string | undefined; values: Values },
    context: CallContext,
  ): Promise<TenantInvitationLink>
  revoke(tenant: string, id: string, context: CallContext): Promise<void>
}

export type TenantOptions<T extends TenantRecord = TenantRecord, Values = undefined> = {
  /** Names the tenant model's queries: `tenant` by default. */
  id?: string | undefined
  location: TenantPlace
  /** Default the `X-Tenant-Id` header. */
  send?: TenantSend | undefined
  /** The tenants the session's user belongs to. */
  list(context: CallContext): Promise<readonly T[]>
  /**
   * Makes `id` the active tenant where the backend keeps it (better-auth's `organization.setActive`). Required with
   * `TenantLocation.session`; with a path or a subdomain the URL switches it, and this runs before the navigation.
   */
  switch?: ((id: string, context: CallContext) => Promise<void>) | undefined
  /** Creates a tenant for the user; without it the app creates none. */
  create?: ((input: TenantInput, context: CallContext) => Promise<T>) | undefined
  /**
   * Whether the session may act in tenant `id`, on the server, before anything reads it: a JWT's tenant claims, a
   * membership table. Default: `list` holds it.
   */
  member?:
    | ((
        id: string,
        context: { session: Session | undefined; signal?: AbortSignal | undefined },
      ) => boolean | Promise<boolean>)
    | undefined
  /** Whether the session may switch to `tenant`; a refusal's reason reaches the agent. */
  canSwitch?: ((tenant: T, session: Session | undefined) => TenantAnswer) | undefined
  canCreate?: ((session: Session | undefined) => TenantAnswer) | undefined
  /** The rows' tenant field: `resourceHandler` filters reads by it, writes it into creates and refuses to move it. */
  field?: string | undefined
  /** Default `TenantLanding.home`. */
  landing?: TenantLanding | undefined
  /** The path inside a tenant that a switch lands on: `/` by default. */
  home?: string | undefined
  /** The active tenant's invitations, for `useTenantInvitations` and `InvitationPanel`. */
  invitations?: TenantInvitations<Values> | undefined
  /**
   * A tenant's overrides of catalog strings in a locale (`(tenant, locale) => db.messages(tenant, locale)`), or a
   * `tenantMessages(…)` with its own options. Merged over the app's catalog, cached per tenant and locale, and checked
   * against each base message's placeholders.
   */
  messages?: TenantMessagesLoader | TenantMessages | undefined
}

export type TenantRequest = { url: string; headers: Headers }

export type Tenant<T extends TenantRecord = TenantRecord, Values = undefined> = {
  readonly id: string
  readonly options: TenantOptions<T, Values>
  readonly location: TenantPlace
  readonly send: TenantSend
  /** The tenant a URL names: its path segment or its subdomain; `undefined` with `TenantLocation.session`. */
  fromUrl(url: string | URL): string | undefined
  /** The tenant a request is for: from its URL, or the location's cookie or header. */
  fromRequest(request: TenantRequest): string | undefined
  /** `path` without its tenant segment; unchanged unless the location is a path. */
  within(path: string): string
  /**
   * `path`, a path inside a tenant, in tenant `id`: `/t/id/path` for a path location, an absolute URL on `id`'s subdomain
   * (with `from`'s protocol and port) for a subdomain one, `path` itself otherwise.
   */
  href(path: string, id: string, from?: string | URL): string
  /** Where a switch from `current` (a path, with its query and hash) to `id` lands. */
  landing(current: string, id: string, from?: string | URL): string
  /**
   * `safeNextPath`, and a path that names a tenant other than `active` that `allowed` doesn't accept lands on
   * `active`'s home: a sign-in link can't drop someone into another tenant's page.
   */
  safeNextPath(
    raw: unknown,
    options: { active: string | undefined; allowed?: (id: string) => boolean; fallback?: string },
  ): string
  /** Whether the session may act in tenant `id`: `member`, else `list` holds it. */
  isMember(id: string, context: { session: Session | undefined; signal?: AbortSignal | undefined }): Promise<boolean>
  /** Refuses an unknown tenant or one `canSwitch` refuses; the active one is allowed. */
  checkSwitch(
    id: unknown,
    context: { session: Session | undefined; tenants: readonly T[] | undefined; locale?: Locale | undefined },
  ): Allowed
  checkCreate(context: { session: Session | undefined; locale?: Locale | undefined }): Allowed
  /** The overrides of `options.messages`; `undefined` without them. */
  readonly messages: TenantMessages | undefined
  /** `base` with tenant `id`'s overrides; `base` itself without `options.messages`. */
  locale(id: string, base: Locale): Promise<TenantLocale | Locale>
}

const defaultSend: TenantSend = { transport: TenantTransport.header, name: "X-Tenant-Id" }
const hasControlCharacter = (text: string) =>
  Array.from(text).some((character) => {
    const code = character.charCodeAt(0)
    return code < 0x20 || code === 0x7f
  })

/** A tenant id that can stand in a URL segment or a host label. */
export function isTenantId(value: unknown): value is string {
  if (!isString(value) || value === "" || value === "." || value === "..") return false
  return !/[/\\?#]/u.test(value) && !hasControlCharacter(value)
}

function decoded(segment: string | undefined): string | undefined {
  if (segment === undefined || segment === "") return undefined
  try {
    const id = decodeURIComponent(segment)
    return isTenantId(id) ? id : undefined
  } catch {
    return undefined
  }
}

function urlOf(url: string | URL): URL | undefined {
  try {
    return isString(url) ? new URL(url, "https://app.invalid") : url
  } catch {
    return undefined
  }
}

function cookieOf(header: string | null, name: string): string | undefined {
  if (header === null) return undefined
  for (const part of header.split(";")) {
    const at = part.indexOf("=")
    if (at > 0 && part.slice(0, at).trim() === name) return decoded(part.slice(at + 1).trim())
  }
  return undefined
}

function splitPath(path: string) {
  const at = path.search(/[?#]/u)
  return at === -1 ? { pathname: path, rest: "" } : { pathname: path.slice(0, at), rest: path.slice(at) }
}

const word = (key: string, values: Record<string, string> | undefined, locale: Locale | undefined) =>
  packageText(`tenant.${key}`, values, locale)

const answer = (given: TenantAnswer | undefined, locale: Locale | undefined, fallback: string): Allowed =>
  toAllowed(refusalIn(given, locale), fallback)

/**
 * A tenant model: where the active tenant lives (a path segment, a subdomain or the session alone), how services
 * send it, the user's tenants, and how to switch and create them. The session's `tenant` scopes every cached read,
 * draft, saved view and job, so a switch never shows another tenant's rows.
 */
export function defineTenant<T extends TenantRecord = TenantRecord, Values = undefined>(
  options: TenantOptions<T, Values>,
): Tenant<T, Values> {
  const location = options.location
  const send = options.send ?? defaultSend
  const home = options.home ?? "/"
  const prefix = location.kind === TenantLocation.path ? (location.prefix ?? "t").replace(/^\/+|\/+$/gu, "") : ""
  const prefixSegments = prefix === "" ? [] : prefix.split("/")

  function parsePath(pathname: string): { id: string; rest: string } | undefined {
    const segments = pathname.split("/").slice(1)
    if (!prefixSegments.every((segment, index) => segments[index] === segment)) return undefined
    const id = decoded(segments[prefixSegments.length])
    if (id === undefined) return undefined
    const rest = segments.slice(prefixSegments.length + 1).join("/")
    return { id, rest: `/${rest}` }
  }

  function fromHost(host: string): string | undefined {
    if (location.kind !== TenantLocation.subdomain) return undefined
    const name = host.toLowerCase().replace(/:\d+$/u, "")
    const root = location.root.toLowerCase().replace(/^\.+/u, "")
    if (!name.endsWith(`.${root}`)) return undefined
    const label = name.slice(0, -root.length - 1)
    if (label.includes(".") || (location.reserved ?? ["www"]).includes(label)) return undefined
    return decoded(label)
  }

  function fromUrl(url: string | URL): string | undefined {
    const parsed = urlOf(url)
    if (parsed === undefined) return undefined
    if (location.kind === TenantLocation.path) return parsePath(parsed.pathname)?.id
    if (location.kind === TenantLocation.subdomain) return fromHost(parsed.host)
    return undefined
  }

  function within(path: string): string {
    if (location.kind !== TenantLocation.path) return path
    const { pathname, rest } = splitPath(path)
    const parsed = parsePath(pathname)
    return parsed === undefined ? path : `${parsed.rest}${rest}`
  }

  function href(path: string, id: string, from?: string | URL): string {
    const inside = path.startsWith("/") ? path : `/${path}`
    const segment = encodeURIComponent(id)
    if (location.kind === TenantLocation.path) {
      const base = `/${[...prefixSegments, segment].join("/")}`
      return inside === "/" ? `${base}/` : `${base}${inside}`
    }
    if (location.kind === TenantLocation.subdomain) {
      const origin = from === undefined ? undefined : urlOf(from)
      const protocol = origin?.protocol ?? "https:"
      const port = origin?.port === undefined || origin.port === "" ? "" : `:${origin.port}`
      return `${protocol}//${segment}.${location.root.replace(/^\.+/u, "")}${port}${inside}`
    }
    return inside
  }

  async function isMember(id: string, context: { session: Session | undefined; signal?: AbortSignal | undefined }) {
    if (!isTenantId(id)) return false
    if (options.member) return options.member(id, context)
    const signal = context.signal ?? new AbortController().signal
    const tenants = await options.list({ signal, session: context.session })
    return tenants.some((tenant) => tenant.id === id)
  }

  const given = options.messages
  const messages = given === undefined ? undefined : isTenantMessages(given) ? given : tenantMessages({ load: given })

  return {
    id: options.id ?? "tenant",
    options,
    messages,
    locale: (id, base) => (messages === undefined ? Promise.resolve(base) : messages.locale(id, base)),
    location,
    send,
    fromUrl,
    fromRequest(request) {
      const named = fromUrl(request.url)
      if (named !== undefined || location.kind !== TenantLocation.session) return named
      const header = location.header === undefined ? undefined : decoded(request.headers.get(location.header) ?? "")
      return (
        header ?? (location.cookie === undefined ? undefined : cookieOf(request.headers.get("cookie"), location.cookie))
      )
    },
    within,
    href,
    landing(current, id, from) {
      const { pathname } = splitPath(current)
      const page = options.landing === TenantLanding.samePage ? within(pathname) : home
      return href(page, id, from)
    },
    safeNextPath(raw, { active, allowed, fallback = "/" }) {
      const path = safeNextPath(raw, "")
      const homeOf = () => (active === undefined ? safeNextPath(fallback) : href(fallback, active))
      if (path === "") return homeOf()
      if (location.kind !== TenantLocation.path) return path
      const named = parsePath(splitPath(path).pathname)?.id
      if (named === undefined || named === active || allowed?.(named) === true) return path
      return homeOf()
    },
    isMember,
    checkSwitch(id, { session, tenants, locale }) {
      if (tenants === undefined) return refuse(word("loading", undefined, locale))
      const found = tenants.find((tenant) => tenant.id === id || tenant.name === id)
      if (found === undefined) return refuse(word("unknown", { name: String(id) }, locale))
      if (found.id === tenantOf(session)) return true
      return answer(options.canSwitch?.(found, session), locale, word("cantSwitch", { name: found.name }, locale))
    },
    checkCreate({ session, locale }) {
      if (!options.create) return refuse(word("noCreate", undefined, locale))
      return answer(options.canCreate?.(session), locale, word("cantCreate", undefined, locale))
    },
  }
}

const tenantFields = new Set<PropertyKey>(["tenant", "organization"] satisfies (keyof Session)[])

function viewIn<S extends Session>(session: S, id: string | undefined): S {
  const view: S = new Proxy(session, {
    get: (target, name, receiver): unknown => {
      if (tenantFields.has(name)) return id
      if (name === "actAs" && target.actAs !== undefined)
        return (agent: AgentIdentity, options?: ActAsOptions) => actAs(view, agent, options)
      return Reflect.get(target, name, receiver)
    },
  })
  return view
}

/** A view of `session` in tenant `id`, so its cache scope and what its services send follow the URL's tenant. */
export function withTenant<S extends Session>(session: S, id: string | undefined): S {
  return tenantOf(session) === id ? session : viewIn(session, id)
}

/** A view of `session` that keeps its current tenant when a live session (a store's getters) switches. */
export function pinTenant<S extends Session>(session: S): S {
  return viewIn(session, tenantOf(session))
}

/** `key` in the session's tenant, for a store that outlives a switch: `draft@acme`. */
export function tenantKey(key: string, session: Parameters<typeof tenantOf>[0]): string {
  const id = tenantOf(session)
  return id === undefined ? key : `${key}@${encodeURIComponent(id)}`
}

// oxlint-disable-next-line typescript/no-explicit-any -- Spec: any app's tenant model, whatever its record type.
export type AnyTenant = Tenant<any, any>
