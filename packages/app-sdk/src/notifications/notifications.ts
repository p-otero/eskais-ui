import { runGoverned } from "../action/governed.ts"
import type { AnyAction } from "../action/action.ts"
import { TargetKind, Operation, ResourceAction, SortDirection } from "../core/constants.ts"
import { callWith, type AttachContext, type RunOptions } from "../core/contracts.ts"
import { isFunction, isRecord, isString } from "../core/guards.ts"
import { allowedDecision, type Decision, deniedDecision, isAllowed, unavailableError } from "../core/decision.ts"
import { followAppLocale, ownText, perLocale } from "../i18n/current-locale.ts"
import { notificationsScreenEn } from "../i18n/catalog-en-parts.ts"
import { lookup, resolveText, type Locale, type Text } from "../i18n/locale.ts"
import { defineLive, type Live } from "../live/live.ts"
import type { Nav } from "../navigation/nav.ts"
import { count as navCount, type NavCount } from "../navigation/nav-count.ts"
import { definedWords } from "../field/defined-words.ts"
import { createResource } from "../resource/resource.ts"
import type { AnyResource, RefreshPolicy, Resource, ToneName } from "../resource/resource-types.ts"
import { readOnlyService } from "../services/read-only-service.ts"
import { tabChannel, type TabChannel } from "../session/tab-channel.ts"
import {
  NotificationCount,
  NotificationSyncType,
  type Notification,
  type NotificationCheckContext,
  type NotificationCounts,
  type NotificationFilter,
  type NotificationKind,
  type NotificationKinds,
  type NotificationOpenContext,
  type NotificationOpenOptions,
  type NotificationSync,
  type NotificationsBackend,
} from "./notification-types.ts"
import {
  countBoth,
  countFilter,
  notificationActionsOf,
  NotificationAct,
  supportsAct,
  unsupportedReason,
  type NotificationActions,
} from "./notification-actions.ts"

const english = { notificationsScreen: notificationsScreenEn }

export { NotificationAct, type NotificationActions } from "./notification-actions.ts"

/** What it reads and writes of `defineNotificationPreferences`: any `Settings` with `toasts` and `muted`. */
export type NotificationMutes = {
  getSnapshot(): { readonly values: { readonly toasts: boolean; readonly muted: readonly string[] } }
  apply(input: unknown): Promise<Decision>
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
  channel?: TabChannel | undefined
  /** Default the catalog's `notifications.<id>.title`, else `notificationsScreen.title`. */
  label?: Text | undefined
  /**
   * Goes to an opened notification in place of `router.navigate(path)`: to reveal a record with filters first. It runs
   * after the check and the read; a rejection fails `open` like a failed act.
   */
  open?: ((notification: Notification<Kind>, context: NotificationOpenContext) => void | Promise<void>) | undefined
}

type Row<Kind extends string> = Notification<Kind>

export type Notifications<Kind extends string = string> = {
  readonly id: string
  readonly options: NotificationsOptions<Kind>
  /** A read-only resource: tables, feeds, counts and agents read notifications through it. */
  readonly resource: Resource<Row<Kind>, string, NotificationFilter<Kind>>
  /** `backend.live` as a `defineLive` of the resource. */
  readonly live: Live<Row<Kind>, string, NotificationFilter<Kind>> | undefined
  readonly kinds: readonly Kind[]
  readonly actions: NotificationActions<Kind>
  /** Whether the backend has the act: `markRead` and `markAllRead` always. */
  supports(act: NotificationAct): boolean
  /** Refuses an act the backend lacks, with why. */
  checkAct(act: NotificationAct): Decision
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
  checkOpen(notification: Row<Kind>, context?: NotificationCheckContext): Decision
  /**
   * Marks it read and goes to its path (through the definition's `open` when it has one); rejects a refusal of
   * `checkOpen`. Resolves with the path.
   */
  open(notification: Row<Kind>, options?: NotificationOpenOptions): Promise<string>
  isMuted(kind: string): boolean
  /** Refuses without `preferences`, and a kind it doesn't define. */
  checkMute(kind: string): Decision
  /** Adds the kind to `preferences`' muted ones; true when it already is, and rejects a refusal of `checkMute`. */
  mute(kind: string): Promise<true>
  /**
   * Whether `preferences` sends a kind through a channel of its own (`sound`, `native`): listed there and not muted.
   * True for every kind without preferences or that channel.
   */
  delivers(channel: string, kind: string): boolean
  /** Not muted, its kind toasts, and toasts are on. */
  shouldToast(notification: Row<Kind>): boolean
  isUnread(notification: Row<Kind>): boolean
  /** Unread and not seen; without the backend's `markSeen`, unread. */
  isUnseen(notification: Row<Kind>): boolean
  isArchived(notification: Row<Kind>): boolean
  /** Snoozed until a time after `now`. */
  isSnoozed(notification: Row<Kind>, now?: number): boolean
  /** In the inbox: not archived and not snoozed. */
  inInbox(notification: Row<Kind>, now?: number): boolean
  /** `unseen` is `unread` without the backend's `markSeen`. */
  counts(options?: RunOptions): Promise<NotificationCounts>
  /** The filter a count asks the service with; `unseen` asks for the unread without the backend's `markSeen`. */
  countFilter(count: NotificationCount): NotificationFilter<Kind>
  /** A nav item's badge: the unread count by default, polled as the resource refreshes. */
  badge(options?: { count?: NotificationCount; tone?: ToneName; refresh?: number }): NavCount
  /** Listens to the other tabs while attached; each attach returns its detach. */
  attach(context?: AttachContext): () => void
  /** What another tab says. Returns the remover. */
  onSync(listener: (sync: NotificationSync) => void): () => void
  /** Tells the other tabs, while attached. */
  announce(sync: NotificationSync): void
  /** Goes where an opened notification leads: the definition's `open`, else `router.navigate(path)`. */
  goTo(notification: Row<Kind>, context: NotificationOpenContext): Promise<void>
}

const syncTypes = new Set<unknown>(Object.values(NotificationSyncType))
const isSyncType = (value: unknown): value is NotificationSyncType => syncTypes.has(value)

function shownValues<Kind extends string>(notification: Row<Kind>) {
  const name = notification.actor?.name
  return { ...notification.values, ...(name === undefined ? {} : { actor: name }) }
}

const noFields = {
  fields: {},
  computed: {},
  filterFields: {},
  hidden: {},
  locked: {},
  relationSort: false,
  groups: [],
  states: undefined,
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
  const word =
    (path: string): Text =>
    (_t, locale) =>
      lookup(locale, `resources.${id}.${path}`) ?? id
  // Spec: the inbox draws its own rows, so the resource declares no fields: agents and exports read each one whole.
  const resource: Resource<Row<Kind>, string, NotificationFilter<Kind>> = createResource(
    {
      key: id,
      label: { one: word("one"), other: word("other") },
      title: (row: Row<Kind>) => row.id,
      columns: [],
      service: readOnlyService(backend.service),
      defaultSort: [{ field: "at", direction: SortDirection.desc }],
      refresh: { interval: 60_000, onFocus: true, ...options.refresh },
      actions: () => Object.values(actions),
    },
    { fields: {}, filterFields: {} },
    {
      words: (given) => definedWords<Row<Kind>>(noFields, given),
      source: () => ({ one: id, other: id, fields: {} }),
    },
  )
  const actions: NotificationActions<Kind> = notificationActionsOf(id, resource, backend)
  const live =
    backend.live === undefined
      ? undefined
      : defineLive<Row<Kind>, string, NotificationFilter<Kind>>(resource, backend.live)
  const navOf = () => (isFunction(options.nav) ? options.nav() : options.nav)
  const resourcesOf = (): readonly AnyResource[] => {
    const given = isFunction(options.resources) ? options.resources() : options.resources
    return given ?? navOf()?.resources() ?? []
  }
  const seen = backend.markSeen !== undefined
  const filterOf = (count: NotificationCount) => countFilter<Kind>(count, seen)
  const supports = (act: NotificationAct) => supportsAct(backend, act)

  const listeners = new Set<(sync: NotificationSync) => void>()
  let channel: TabChannel | undefined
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
    isUnread(notification) && (!seen || notification.seenAt === undefined || notification.seenAt === null)
  const isArchived = (notification: Row<Kind>) =>
    notification.archivedAt !== undefined && notification.archivedAt !== null
  const isSnoozed = (notification: Row<Kind>, now = Date.now()) =>
    isString(notification.snoozedUntil) && Date.parse(notification.snoozedUntil) > now

  function texts(locale: Locale | undefined) {
    const kindLabel = (kind: Kind) => lookup(locale, `notifications.${id}.kinds.${kind}.label`) ?? kind
    const checkAct = (act: NotificationAct): Decision =>
      supports(act) ? allowedDecision() : deniedDecision(unsupportedReason(locale))
    const checkMute = (kind: string): Decision =>
      options.preferences && kinds.some((known) => known === kind)
        ? allowedDecision()
        : deniedDecision(ownText(english, "notificationsScreen.cantMute", undefined, locale))
    const checkOpen = (notification: Row<Kind>, context: NotificationCheckContext = {}): Decision => {
      const path = pathOf(notification)
      if (path === undefined) return deniedDecision(ownText(english, "notificationsScreen.noLink", undefined, locale))
      const nav = context.nav ?? navOf()
      const asking = { session: context.session, notAllowed: context.notAllowed }
      if (nav) return nav.checkPath(path.split(/[?#]/u)[0], asking)
      const target = targetOf(notification)
      return target ? target.resource.check(ResourceAction.get, undefined, asking) : allowedDecision()
    }
    return {
      locale,
      label:
        resolveText(options.label, locale) ??
        lookup(locale, `notifications.${id}.title`) ??
        ownText(english, "notificationsScreen.title", undefined, locale),
      kindLabel,
      title: (notification: Row<Kind>) =>
        lookup(locale, `notifications.${id}.kinds.${notification.kind}.title`, shownValues(notification)) ??
        notification.title ??
        kindLabel(notification.kind),
      body: (notification: Row<Kind>) =>
        lookup(locale, `notifications.${id}.kinds.${notification.kind}.body`, shownValues(notification)) ??
        notification.body,
      checkOpen,
      checkAct,
      checkMute,
      async mute(kind: string): Promise<true> {
        const allowed = checkMute(kind)
        if (!isAllowed(allowed)) throw unavailableError("mute", allowed.reason)
        const preferences = options.preferences
        if (!preferences || isMuted(kind)) return true
        const saved = await preferences.apply({ muted: [...preferences.getSnapshot().values.muted, kind] })
        if (!isAllowed(saved)) throw unavailableError("mute", saved.reason)
        return true
      },
      async open(notification: Row<Kind>, run: NotificationOpenOptions = {}) {
        const allowed = checkOpen(notification, run)
        if (!isAllowed(allowed)) throw unavailableError("open", allowed.reason)
        const path = pathOf(notification) ?? ""
        if (isUnread(notification))
          await runGoverned(actions.markRead, { kind: TargetKind.row, row: notification }, undefined, run)
        const nav = run.nav ?? navOf()
        await goTo(notification, { router: run.router ?? nav?.router, nav, path })
        return path
      },
    }
  }

  async function goTo(notification: Row<Kind>, context: NotificationOpenContext) {
    if (options.open) await options.open(notification, context)
    else context.router?.navigate(context.path)
  }

  const localized = new WeakMap<Locale, Notifications<Kind>>()

  const base: Notifications<Kind> = {
    id,
    options,
    resource,
    live,
    kinds,
    actions,
    supports,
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
    delivers(through, kind) {
      if (isMuted(kind)) return false
      const values: unknown = options.preferences?.getSnapshot().values
      const listed = isRecord(values) ? values[through] : undefined
      if (!Array.isArray(listed)) return true
      const list: readonly unknown[] = listed
      return list.includes(kind)
    },
    shouldToast(notification) {
      const values = options.preferences?.getSnapshot().values
      return kindOf(notification)?.toast !== false && !isMuted(notification.kind) && values?.toasts !== false
    },
    isUnread,
    isUnseen,
    isArchived,
    isSnoozed,
    inInbox: (notification, now) => !isArchived(notification) && !isSnoozed(notification, now),
    counts: (run = {}) =>
      callWith(run, Operation.query, async (context) => {
        const both = await countBoth(backend, filterOf, context)
        return seen ? both : { unseen: both.unread, unread: both.unread }
      }),
    goTo,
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
        stopListening = channel.onMessage((message) => {
          if (!isRecord(message) || message.notifications !== id || !isSyncType(message.type)) return
          const ids = Array.isArray(message.ids) ? message.ids.filter(isString) : undefined
          const token = isString(message.token) ? message.token : undefined
          for (const listener of listeners)
            listener({ type: message.type, ...(ids ? { ids } : {}), ...(token === undefined ? {} : { token }) })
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
