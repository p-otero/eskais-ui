import { defineAction, type Action, type AnyAction } from "../action/action.ts"
import { ActionScope, ActionTargetKind, Operation, ResourceAction, SortDirection } from "../core/constants.ts"
import { callWith, type AttachContext, type CallContext, type RunOptions } from "../core/contracts.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { refuse, unavailableError, type Allowed } from "../core/refusal.ts"
import { followAppLocale, packageText, perLocale } from "../i18n/app-locale.ts"
import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import { defineLive, type Live } from "../live/live.ts"
import { count as navCount, type Nav, type NavCount } from "../navigation/nav.ts"
import { defineResource } from "../resource/resource.ts"
import type { AnyResource, RefreshPolicy, Resource, ToneName } from "../resource/resource-types.ts"
import { readOnlyService } from "../services/read-only-service.ts"
import { onTabMessage, tabChannel, type TabChannelLike } from "../session/tab-channel.ts"
import {
  NotificationCount,
  NotificationSyncType,
  type Notification,
  type NotificationCheckContext,
  type NotificationCounts,
  type NotificationFilter,
  type NotificationIds,
  type NotificationKind,
  type NotificationKinds,
  type NotificationOpenOptions,
  type NotificationSync,
  type NotificationUntil,
  type NotificationsBackend,
} from "./notification-types.ts"

/** The acts on notifications, each a `defineAction` whose id is `<notifications id>.<act>`. */
export const NotificationAct = {
  markSeen: "markSeen",
  markRead: "markRead",
  markUnread: "markUnread",
  markAllRead: "markAllRead",
  archive: "archive",
  unarchive: "unarchive",
  snooze: "snooze",
} as const
export type NotificationAct = (typeof NotificationAct)[keyof typeof NotificationAct]

/** What decides which toasts show: the person's `defineNotificationPreferences`, or anything with the same values. */
/** What it reads and writes of `defineNotificationPreferences`: any `Settings` with `toasts` and `muted`. */
export type NotificationMutes = {
  getSnapshot(): { readonly values: { readonly toasts: boolean; readonly muted: readonly string[] } }
  apply(input: unknown): Promise<Allowed>
}

export type NotificationsOptions<Kind extends string> = {
  /** Names the resource, the actions (`<id>.markRead`) and the catalog's `notifications.<id>`. */
  id: string
  kinds: NotificationKinds<Kind>
  backend: NotificationsBackend<Kind>
  /** The resources a notification's `link: { resource }` names by key; the nav's by default. */
  resources?: readonly AnyResource[] | (() => readonly AnyResource[]) | undefined
  /** Whose `checkPath` decides whether a link opens; a function when the two modules import each other. */
  nav?: Nav | (() => Nav) | undefined
  /** Polls every 60 s while the page is visible, and when the window gets focus, unless `backend.live` pushes. */
  refresh?: RefreshPolicy | undefined
  /** Muted kinds and toasts off show no toast. */
  preferences?: NotificationMutes | undefined
  /** A kind's action that ran marks its notification read. Default true. */
  readOnAction?: boolean | undefined
  /** Reads, archives and toasts shown reach the app's other tabs. Default true. */
  crossTab?: boolean | undefined
  channel?: TabChannelLike | undefined
  /** Default the catalog's `notifications.<id>.title`, else `notificationsScreen.title`. */
  label?: Text | undefined
}

type Row<Kind extends string> = Notification<Kind>

export type NotificationActions<Kind extends string> = {
  readonly markSeen: Action<Row<Kind>, NotificationUntil, void>
  readonly markRead: Action<Row<Kind>, void, void>
  readonly markUnread: Action<Row<Kind>, void, void>
  readonly markAllRead: Action<Row<Kind>, NotificationUntil, void>
  readonly archive: Action<Row<Kind>, void, void>
  readonly unarchive: Action<Row<Kind>, void, void>
  readonly snooze: Action<Row<Kind>, NotificationUntil, void>
}

export type Notifications<Kind extends string = string> = {
  readonly id: string
  readonly options: NotificationsOptions<Kind>
  /** A read-only resource: tables, feeds, counts and agents read notifications through it. */
  readonly resource: Resource<Row<Kind>, string, NotificationFilter<Kind>>
  /** `backend.live` as a `defineLive` of the resource. */
  readonly live: Live<Row<Kind>, string, NotificationFilter<Kind>> | undefined
  readonly kinds: readonly Kind[]
  readonly actions: NotificationActions<Kind>
  /** `undefined` for the definition itself, which speaks the app's language. */
  readonly locale: Locale | undefined
  /** A copy worded in `locale`, cached. */
  in(locale: Locale | undefined): Notifications<Kind>
  readonly label: string
  /** The catalog's `notifications.<id>.kinds.<kind>.label`, else the kind. */
  kindLabel(kind: Kind): string
  /** The catalog's `….kinds.<kind>.title` with its `values` and `actor`, else the server's `title`, else the kind's label. */
  title(notification: Row<Kind>): string
  /** The catalog's `….kinds.<kind>.body`, else the server's `body`. */
  body(notification: Row<Kind>): string | undefined
  kindOf(notification: Row<Kind>): NotificationKind<Kind> | undefined
  tone(notification: Row<Kind>): ToneName | undefined
  icon(notification: Row<Kind>): unknown
  /** Its kind's actions that still apply: those its `actions` lists, or all of them. */
  actionsFor(notification: Row<Kind>): readonly AnyAction[]
  /** The linked record (the target an action runs on), when the link names a resource this definition knows. */
  targetOf(notification: Row<Kind>): { resource: AnyResource; id: unknown } | undefined
  /** Where it leads: the kind's `link`, else its own. */
  pathOf(notification: Row<Kind>): string | undefined
  /** Refuses one with no link, and one the nav's `checkPath` (or the record's `get`) refuses for the session. */
  checkOpen(notification: Row<Kind>, context?: NotificationCheckContext): Allowed
  /** Marks it read and goes to its path; rejects a refusal of `checkOpen`. Resolves with the path. */
  open(notification: Row<Kind>, options?: NotificationOpenOptions): Promise<string>
  isMuted(kind: string): boolean
  /** Refuses without `preferences`, and a kind it doesn't define. */
  checkMute(kind: string): Allowed
  /** Adds the kind to `preferences`' muted ones; true when it already is, and rejects a refusal of `checkMute`. */
  mute(kind: string): Promise<true>
  /** Not muted, its kind toasts, and toasts are on. */
  shouldToast(notification: Row<Kind>): boolean
  isUnread(notification: Row<Kind>): boolean
  isUnseen(notification: Row<Kind>): boolean
  isArchived(notification: Row<Kind>): boolean
  /** Snoozed until a time after `now`. */
  isSnoozed(notification: Row<Kind>, now?: number): boolean
  /** In the inbox: not archived and not snoozed. */
  inInbox(notification: Row<Kind>, now?: number): boolean
  counts(options?: RunOptions): Promise<NotificationCounts>
  /** The filter a count asks the service with. */
  countFilter(count: NotificationCount): NotificationFilter<Kind>
  /** A nav item's badge: the unread count by default, polled as the resource refreshes. */
  badge(options?: { count?: NotificationCount; tone?: ToneName; refresh?: number }): NavCount
  /** Listens to the other tabs while attached; each attach returns its detach. */
  attach(context?: AttachContext): () => void
  /** What another tab says. Returns the remover. */
  onSync(listener: (sync: NotificationSync) => void): () => void
  /** Tells the other tabs, while attached. */
  announce(sync: NotificationSync): void
}

const isoNow = () => new Date().toISOString()

const idsOf = <Kind extends string>(rows: readonly Row<Kind>[]): NotificationIds => ({ ids: rows.map((row) => row.id) })

function rowsOfTarget<Kind extends string>(target: { kind: string; row?: Row<Kind>; rows?: readonly Row<Kind>[] }) {
  if (target.kind === ActionTargetKind.row && target.row) return [target.row]
  if (target.kind === ActionTargetKind.rows && target.rows) return target.rows
  return []
}

function isSyncType(value: unknown): value is NotificationSyncType {
  return value === NotificationSyncType.changed || value === NotificationSyncType.arrived
}

const actText =
  (act: NotificationAct) =>
  (_row: unknown, locale: Locale): string =>
    packageText(`notificationsScreen.${act}`, undefined, locale)

function shownValues<Kind extends string>(notification: Row<Kind>) {
  const name = notification.actor?.name
  return { ...notification.values, ...(name === undefined ? {} : { actor: name }) }
}

function defineActions<Kind extends string>(
  id: string,
  resource: AnyResource,
  backend: NotificationsBackend<Kind>,
): NotificationActions<Kind> {
  const rowAct = (
    act: NotificationAct,
    run: (ids: NotificationIds, context: CallContext) => Promise<void>,
    optimistic: (row: Row<Kind>) => Row<Kind>,
  ) =>
    defineAction<Row<Kind>, void, void>({
      id: `${id}.${act}`,
      label: actText(act),
      resource,
      requires: false,
      scope: [ActionScope.row, ActionScope.bulk],
      success: false,
      optimistic,
      run: (target, _input, context) => run(idsOf(rowsOfTarget(target)), context),
    })
  const global = (act: NotificationAct, run: (input: NotificationUntil, context: CallContext) => Promise<void>) =>
    defineAction<Row<Kind>, NotificationUntil, void>({
      id: `${id}.${act}`,
      label: actText(act),
      resource,
      requires: false,
      scope: ActionScope.global,
      success: false,
      run: (_target, input, context) => run(input, context),
    })
  return {
    markSeen: global(NotificationAct.markSeen, (input, context) => backend.markSeen(input, context)),
    markRead: rowAct(
      NotificationAct.markRead,
      (ids, context) => backend.markRead(ids, context),
      (row) => ({ ...row, readAt: row.readAt ?? isoNow(), seenAt: row.seenAt ?? isoNow() }),
    ),
    markUnread: rowAct(
      NotificationAct.markUnread,
      (ids, context) => backend.markUnread(ids, context),
      (row) => ({ ...row, readAt: null }),
    ),
    markAllRead: global(NotificationAct.markAllRead, (input, context) => backend.markRead(input, context)),
    archive: rowAct(
      NotificationAct.archive,
      (ids, context) => backend.archive(ids, context),
      (row) => ({ ...row, archivedAt: row.archivedAt ?? isoNow() }),
    ),
    unarchive: rowAct(
      NotificationAct.unarchive,
      (ids, context) => backend.unarchive(ids, context),
      (row) => ({ ...row, archivedAt: null }),
    ),
    snooze: defineAction<Row<Kind>, NotificationUntil, void>({
      id: `${id}.${NotificationAct.snooze}`,
      label: actText(NotificationAct.snooze),
      resource,
      requires: false,
      scope: [ActionScope.row, ActionScope.bulk],
      success: false,
      optimistic: (row, input) => ({ ...row, snoozedUntil: input.until }),
      run: (target, input, context) => backend.snooze({ ...idsOf(rowsOfTarget(target)), until: input.until }, context),
    }),
  }
}

async function countBoth<Kind extends string>(
  backend: NotificationsBackend<Kind>,
  filterOf: (count: NotificationCount) => NotificationFilter<Kind>,
  context: CallContext,
): Promise<NotificationCounts> {
  if (backend.counts) return backend.counts(context)
  const one = async (count: NotificationCount) => {
    const filter = filterOf(count)
    if (backend.service.count) return backend.service.count(filter, context)
    const page = await backend.service.list({ filter, sort: [], size: 1, position: { page: 1 } }, context)
    return page.total ?? page.items.length
  }
  const [unseen, unread] = await Promise.all([one(NotificationCount.unseen), one(NotificationCount.unread)])
  return { unseen, unread }
}

function countFilter<Kind extends string>(count: NotificationCount): NotificationFilter<Kind> {
  return count === NotificationCount.unseen ? { archived: false, unseen: true } : { archived: false, read: false }
}

const channelName = (id: string) => `app-sdk-notifications:${id}`

/**
 * An in-app notification inbox over any backend: a read-only resource of notifications (so tables, feeds, counts,
 * live updates and agents work), the acts on them as `defineAction`s with optimistic changes, each kind's wording from
 * the catalog's `notifications.<id>.kinds.<kind>` and its own actions, and links checked against the nav. Seen and
 * read differ: the bell's badge counts what it hasn't shown, and each notification stays unread until it's opened.
 */
export function defineNotifications<const Kind extends string>(
  options: NotificationsOptions<Kind>,
): Notifications<Kind> {
  const { id, backend } = options
  const kinds = Object.keys(options.kinds).filter((kind): kind is Kind => kind in options.kinds)
  const resource: Resource<Row<Kind>, string, NotificationFilter<Kind>> = defineResource<Row<Kind>>()({
    key: id,
    service: readOnlyService(backend.service),
    id: (row) => row.id,
    defaultSort: [{ field: "at", direction: SortDirection.desc }],
    refresh: { interval: 60_000, onFocus: true, ...options.refresh },
    actions: () => Object.values(actions),
  })
  const actions: NotificationActions<Kind> = defineActions(id, resource, backend)
  const live =
    backend.live === undefined
      ? undefined
      : defineLive<Row<Kind>, string, NotificationFilter<Kind>>(resource, backend.live)
  const navOf = () => (isFunction(options.nav) ? options.nav() : options.nav)
  const resourcesOf = (): readonly AnyResource[] => {
    const given = isFunction(options.resources) ? options.resources() : options.resources
    return given ?? navOf()?.resources() ?? []
  }
  const filterOf = (count: NotificationCount) => countFilter<Kind>(count)

  const listeners = new Set<(sync: NotificationSync) => void>()
  let channel: TabChannelLike | undefined
  let attached = 0
  let stopListening: (() => void) | undefined

  const kindOf = (notification: Row<Kind>): NotificationKind<Kind> | undefined =>
    Object.hasOwn(options.kinds, notification.kind) ? options.kinds[notification.kind] : undefined

  const targetOf = (notification: Row<Kind>) => {
    const own = kindOf(notification)?.link?.(notification)
    if (own !== undefined) return isString(own) ? undefined : { resource: own.resource, id: own.id }
    const link = notification.link
    if (!link || !("resource" in link)) return undefined
    const target = resourcesOf().find((entry) => entry.key === link.resource)
    if (!target) return undefined
    const recordId: unknown = target.parseId(String(link.id))
    return { resource: target, id: recordId }
  }

  const pathOf = (notification: Row<Kind>): string | undefined => {
    const own = kindOf(notification)?.link?.(notification)
    if (isString(own)) return own
    if (own !== undefined)
      return own.tab === undefined ? own.resource.paths.detail(own.id) : own.resource.paths.tab(own.id, own.tab)
    const link = notification.link
    if (!link) return undefined
    if ("to" in link) return link.to
    const target = targetOf(notification)
    if (!target) return undefined
    return link.tab === undefined
      ? target.resource.paths.detail(target.id)
      : target.resource.paths.tab(target.id, link.tab)
  }

  const isMuted = (kind: string) => options.preferences?.getSnapshot().values.muted.includes(kind) ?? false
  const isUnread = (notification: Row<Kind>) => notification.readAt === undefined || notification.readAt === null
  const isUnseen = (notification: Row<Kind>) =>
    isUnread(notification) && (notification.seenAt === undefined || notification.seenAt === null)
  const isArchived = (notification: Row<Kind>) =>
    notification.archivedAt !== undefined && notification.archivedAt !== null
  const isSnoozed = (notification: Row<Kind>, now = Date.now()) =>
    isString(notification.snoozedUntil) && Date.parse(notification.snoozedUntil) > now

  function texts(locale: Locale | undefined) {
    const kindLabel = (kind: Kind) => lookup(locale, `notifications.${id}.kinds.${kind}.label`) ?? kind
    const checkMute = (kind: string): Allowed =>
      options.preferences && kinds.some((known) => known === kind)
        ? true
        : refuse(packageText("notificationsScreen.cantMute", undefined, locale))
    const checkOpen = (notification: Row<Kind>, context: NotificationCheckContext = {}): Allowed => {
      const path = pathOf(notification)
      if (path === undefined) return refuse(packageText("notificationsScreen.noLink", undefined, locale))
      const nav = context.nav ?? navOf()
      const asking = { session: context.session, notAllowed: context.notAllowed }
      if (nav) return nav.checkPath(path.split(/[?#]/u)[0], asking)
      const target = targetOf(notification)
      return target ? target.resource.check(ResourceAction.get, undefined, asking) : true
    }
    return {
      locale,
      label:
        resolveText(options.label, locale) ??
        lookup(locale, `notifications.${id}.title`) ??
        packageText("notificationsScreen.title", undefined, locale),
      kindLabel,
      title: (notification: Row<Kind>) =>
        lookup(locale, `notifications.${id}.kinds.${notification.kind}.title`, shownValues(notification)) ??
        notification.title ??
        kindLabel(notification.kind),
      body: (notification: Row<Kind>) =>
        lookup(locale, `notifications.${id}.kinds.${notification.kind}.body`, shownValues(notification)) ??
        notification.body,
      checkOpen,
      checkMute,
      async mute(kind: string): Promise<true> {
        const allowed = checkMute(kind)
        if (allowed !== true) throw unavailableError("mute", allowed.reason)
        const preferences = options.preferences
        if (!preferences || isMuted(kind)) return true
        const saved = await preferences.apply({ muted: [...preferences.getSnapshot().values.muted, kind] })
        if (saved !== true) throw unavailableError("mute", saved.reason)
        return true
      },
      async open(notification: Row<Kind>, run: NotificationOpenOptions = {}) {
        const allowed = checkOpen(notification, run)
        if (allowed !== true) throw unavailableError("open", allowed.reason)
        const path = pathOf(notification) ?? ""
        if (isUnread(notification))
          await actions.markRead.execute({ kind: ActionTargetKind.row, row: notification }, undefined, run)
        ;(run.router ?? (run.nav ?? navOf())?.router)?.navigate(path)
        return path
      },
    }
  }

  const localized = new WeakMap<Locale, Notifications<Kind>>()

  const base: Notifications<Kind> = {
    id,
    options,
    resource,
    live,
    kinds,
    actions,
    ...texts(undefined),
    in(locale) {
      if (!locale) return base
      const known = localized.get(locale)
      if (known) return known
      const made: Notifications<Kind> = { ...base, ...texts(locale) }
      localized.set(locale, made)
      return made
    },
    kindOf,
    tone: (notification) => kindOf(notification)?.tone,
    icon: (notification) => kindOf(notification)?.icon,
    actionsFor(notification) {
      const all = kindOf(notification)?.actions ?? []
      const listed = notification.actions
      return listed === undefined ? all : all.filter((action) => listed.includes(action.id))
    },
    targetOf,
    pathOf,
    isMuted,
    shouldToast(notification) {
      const values = options.preferences?.getSnapshot().values
      return kindOf(notification)?.toast !== false && !isMuted(notification.kind) && values?.toasts !== false
    },
    isUnread,
    isUnseen,
    isArchived,
    isSnoozed,
    inInbox: (notification, now) => !isArchived(notification) && !isSnoozed(notification, now),
    counts: (run = {}) => callWith(run, Operation.query, (context) => countBoth(backend, filterOf, context)),
    countFilter: filterOf,
    badge(given = {}) {
      const interval = resource.refresh.interval
      const refresh = given.refresh ?? (interval === false ? undefined : interval)
      return navCount(resource, filterOf(given.count ?? NotificationCount.unread), {
        ...(given.tone === undefined ? {} : { tone: given.tone }),
        ...(refresh === undefined ? {} : { refresh }),
      })
    },
    attach() {
      if (options.crossTab === false) return () => undefined
      attached += 1
      if (attached === 1) {
        channel = options.channel ?? tabChannel(channelName(id))
        stopListening = onTabMessage(channel, (message) => {
          if (!isRecord(message) || message.notifications !== id || !isSyncType(message.type)) return
          const ids = Array.isArray(message.ids) ? message.ids.filter(isString) : undefined
          for (const listener of listeners) listener({ type: message.type, ...(ids ? { ids } : {}) })
        })
      }
      let detached = false
      return () => {
        if (detached) return
        detached = true
        attached -= 1
        if (attached > 0) return
        stopListening?.()
        stopListening = undefined
        if (!options.channel) channel?.close()
        channel = undefined
      }
    },
    onSync(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    announce(sync) {
      channel?.post({ notifications: id, ...sync })
    },
  }
  return followAppLocale(base, ["label"], perLocale(texts))
}
