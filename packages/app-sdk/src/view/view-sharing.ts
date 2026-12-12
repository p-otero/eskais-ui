import type { CheckContext } from "../core/contracts.ts"
import { isRecord, isText, valuesOf, isOneOf } from "../core/guards.ts"
import { refuse, toAllowed, type Allowed, type Refusal } from "../core/refusal.ts"
import { packageText } from "../i18n/app-locale.ts"
import { refusalIn, type Locale, type TextRefusal } from "../i18n/locale.ts"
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

type ViewRule = (view: SavedView<unknown>, session: Session | undefined) => boolean | Refusal | TextRefusal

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

/** Who sees, changes and shares a saved view, the same in the browser and on the server. */
export type ViewSharing = {
  readonly options: ViewSharingOptions
  /** The session's user id, which a saved view keeps as its `owner`. */
  owner(context?: CheckContext): string | undefined
  /** Its owner's, or shared with a group the session is in; a view without an owner is the session's own. */
  sees(view: SavedView<unknown>, context?: CheckContext): boolean
  isOwn(view: SavedView<unknown>, context?: CheckContext): boolean
  audiences(context?: CheckContext): readonly ViewAudienceEntry[]
  /** Refuses a session that can't share, an audience outside `audiences`, and a view it can't change. */
  checkShare(view: SavedView<unknown>, audience: readonly ViewAudienceEntry[], context?: CheckContext): Allowed
  /** Its owner, or a session `canManage` allows. */
  checkEdit(view: SavedView<unknown>, context?: CheckContext): Allowed
  checkRemove(view: SavedView<unknown>, context?: CheckContext): Allowed
  /** The same rules, their refusals worded in `locale`; the app's language by default. */
  in(locale: Locale | undefined): ViewSharing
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

const owner = (session: Session | undefined) => userScope(session) ?? undefined
const isOwn = (view: SavedView<unknown>, session: Session | undefined) =>
  view.owner === undefined || view.owner === owner(session)

export function defineViewSharing(options: ViewSharingOptions = {}): ViewSharing {
  return sharingIn(options, undefined)
}

function sharingIn(options: ViewSharingOptions, locale: Locale | undefined): ViewSharing {
  const word = (key: string, values?: Record<string, string>) => packageText(`viewSharing.${key}`, values, locale)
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

  function checkEdit(view: SavedView<unknown>, { session }: CheckContext = {}): Allowed {
    if (isOwn(view, session)) return true
    return toAllowed(
      refusalIn(options.canManage?.(view, session) ?? false, locale),
      word("notOwner", { label: view.label }),
    )
  }

  return {
    options,
    owner: ({ session } = {}) => owner(session),
    isOwn: (view, { session } = {}) => isOwn(view, session),
    sees: (view, { session } = {}) =>
      isOwn(view, session) || audienceOf(view, tenantOf(session)).some((entry) => reaches(entry, session)),
    audiences: ({ session } = {}) => audiences(session),
    checkShare(view, audience, { session } = {}) {
      const edit = checkEdit(view, { session })
      if (edit !== true) return edit
      if (audience.length === 0) return true
      const can = options.canShare
        ? options.canShare(view, session)
        : (session?.can(ViewUse.share, { resource: view.resource, row: view }) ?? false)
      const allowed = toAllowed(refusalIn(can, locale), word("cantShare"))
      if (allowed !== true) return allowed
      const offered = audiences(session)
      const outside = audience.find((entry) => !offered.some((known) => sameEntry(known, entry)))
      if (outside === undefined) return true
      return refuse(word("cantShareWith", { name: outside.label ?? outside.id }))
    },
    checkEdit,
    checkRemove: checkEdit,
    in: (next) => sharingIn(options, next),
  }
}
