import { isRecord, isString, isText, valuesOf, isOneOf } from "../core/guards.ts"
import { refuse, toAllowed, type Allowed, type Refusal } from "../core/refusal.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"
import { tenantOf, userScope } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import type { SavedView } from "./saved-views.ts"

/** Who a shared view reaches inside the tenant: everyone in it, a role, or a team. */
export const ViewAudience = { tenant: "tenant", role: "role", team: "team" } as const
export type ViewAudience = (typeof ViewAudience)[keyof typeof ViewAudience]

const audienceKinds = valuesOf(ViewAudience)

/** One group a view is shared with; `id` is the role's or team's id, and the tenant's for `ViewAudience.tenant`. */
export type ViewAudienceEntry = {
  readonly kind: ViewAudience
  readonly id: string
  /** As the share menu shows it; the id without one. */
  readonly label?: string | undefined
}

/** The `session.can` uses the default rules ask: map them in `definePermissions`' `uses`. */
export const ViewUse = { share: "shareView", manage: "manageViews" } as const
export type ViewUse = (typeof ViewUse)[keyof typeof ViewUse]

type ViewRule = (view: SavedView<unknown>, session: Session | undefined) => boolean | Refusal

export type ViewSharingOptions = {
  /** The session's roles in the active tenant. Default: `claims.roles`, `claims.role`, `user.roles` or `user.role`. */
  roles?: ((session: Session | undefined) => readonly string[]) | undefined
  /** The session's teams in the active tenant. Default: `claims.teams` or `user.teams`. */
  teams?: ((session: Session | undefined) => readonly string[]) | undefined
  /**
   * The groups the session may share with, which the share menu offers. Default: the whole tenant, and each role and
   * team the session has.
   */
  audiences?: ((session: Session | undefined) => readonly ViewAudienceEntry[]) | undefined
  /** Whether the session may share `view` at all. Default `session.can(ViewUse.share, …)`. */
  canShare?: ViewRule | undefined
  /** Whether the session may change or delete a view someone else saved. Default: nobody may. */
  canManage?: ViewRule | undefined
}

/** Whose rules apply: the session asking, and the language a refusal is worded in (the app's by default). */
export type ViewSharingContext = { session?: Session | undefined; locale?: Locale | undefined }

/** Who sees, changes and shares a saved view, the same in the browser and on the server. */
export type ViewSharing = {
  readonly options: ViewSharingOptions
  /** The session's user id, which a saved view keeps as its `owner`. */
  owner(context: ViewSharingContext): string | undefined
  /** Its owner's, or shared with a group the session is in; a view without an owner is the session's own. */
  sees(view: SavedView<unknown>, context: ViewSharingContext): boolean
  isOwn(view: SavedView<unknown>, context: ViewSharingContext): boolean
  audiences(context: ViewSharingContext): readonly ViewAudienceEntry[]
  /** Refuses a session that can't share, an audience outside `audiences`, and a view it can't change. */
  checkShare(view: SavedView<unknown>, audience: readonly ViewAudienceEntry[], context: ViewSharingContext): Allowed
  /** Its owner, or a session `canManage` allows. */
  checkEdit(view: SavedView<unknown>, context: ViewSharingContext): Allowed
  checkRemove(view: SavedView<unknown>, context: ViewSharingContext): Allowed
}

const texts = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter(isText) : isText(value) ? [value] : []

function fromSession(session: Session | undefined, names: readonly string[]): readonly string[] {
  const claims: unknown = session === undefined ? undefined : Reflect.get(session, "claims")
  for (const source of [claims, session?.user]) {
    if (!isRecord(source)) continue
    for (const name of names) {
      const found = texts(source[name])
      if (found.length > 0) return found
    }
  }
  return []
}

/** Whether `value` is an audience entry, as a body or a store reads it back. */
export function isViewAudienceEntry(value: unknown): value is ViewAudienceEntry {
  return isRecord(value) && isOneOf(audienceKinds, value.kind) && isText(value.id)
}

/** The view's audience; a view saved with `shared: true` and none reaches the whole tenant. */
export function audienceOf(view: SavedView<unknown>, tenant: string | undefined): readonly ViewAudienceEntry[] {
  if (view.audience !== undefined && view.audience.length > 0) return view.audience
  return view.shared === true ? [{ kind: ViewAudience.tenant, id: tenant ?? "" }] : []
}

/** Whether anyone but its owner sees it. */
export function isSharedView(view: SavedView<unknown>): boolean {
  return view.shared === true || (view.audience?.length ?? 0) > 0
}

const sameEntry = (left: ViewAudienceEntry, right: ViewAudienceEntry) =>
  left.kind === right.kind && left.id === right.id

const word = (key: string, values: Record<string, string> | undefined, locale: Locale | undefined) =>
  packageText(`viewSharing.${key}`, values, locale)

const owner = (session: Session | undefined) => userScope(session) ?? undefined
const isOwn = (view: SavedView<unknown>, session: Session | undefined) =>
  view.owner === undefined || view.owner === owner(session)

export function defineViewSharing(options: ViewSharingOptions = {}): ViewSharing {
  const roles = (session: Session | undefined) =>
    options.roles ? options.roles(session) : fromSession(session, ["roles", "role"])
  const teams = (session: Session | undefined) =>
    options.teams ? options.teams(session) : fromSession(session, ["teams"])

  const audiences = (session: Session | undefined): readonly ViewAudienceEntry[] =>
    options.audiences
      ? options.audiences(session)
      : [
          { kind: ViewAudience.tenant, id: tenantOf(session) ?? "" },
          ...roles(session).map((id) => ({ kind: ViewAudience.role, id })),
          ...teams(session).map((id) => ({ kind: ViewAudience.team, id })),
        ]

  function reaches(entry: ViewAudienceEntry, session: Session | undefined) {
    if (entry.kind === ViewAudience.tenant) return entry.id === "" || entry.id === tenantOf(session)
    return (entry.kind === ViewAudience.role ? roles(session) : teams(session)).includes(entry.id)
  }

  function checkEdit(view: SavedView<unknown>, { session, locale }: ViewSharingContext): Allowed {
    if (isOwn(view, session)) return true
    const fallback = word("notOwner", { label: view.label }, locale)
    return toAllowed(options.canManage?.(view, session) ?? false, fallback)
  }

  return {
    options,
    owner: ({ session }) => owner(session),
    isOwn: (view, { session }) => isOwn(view, session),
    sees: (view, { session }) =>
      isOwn(view, session) || audienceOf(view, tenantOf(session)).some((entry) => reaches(entry, session)),
    audiences: ({ session }) => audiences(session),
    checkShare(view, audience, context) {
      const { session, locale } = context
      const edit = checkEdit(view, context)
      if (edit !== true) return edit
      if (audience.length === 0) return true
      const can = options.canShare
        ? options.canShare(view, session)
        : (session?.can(ViewUse.share, { resource: view.resource, row: view }) ?? false)
      const allowed = toAllowed(can, word("cantShare", undefined, locale))
      if (allowed !== true) return allowed
      const offered = audiences(session)
      const outside = audience.find((entry) => !offered.some((known) => sameEntry(known, entry)))
      if (outside === undefined) return true
      return refuse(word("cantShareWith", { name: outside.label ?? outside.id }, locale))
    },
    checkEdit,
    checkRemove: checkEdit,
  }
}

/** The audience entries a body names, or `undefined` when it names none or one isn't an entry. */
export function audienceFrom(value: unknown): ViewAudienceEntry[] | undefined {
  if (!Array.isArray(value)) return undefined
  const entries = value.filter(isViewAudienceEntry)
  if (entries.length !== value.length) return undefined
  return entries.map((entry) => ({
    kind: entry.kind,
    id: entry.id,
    ...(isString(entry.label) ? { label: entry.label } : {}),
  }))
}
