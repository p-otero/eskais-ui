"use client"

import { runGoverned } from "../../action/governed.ts"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useState } from "react"

import type { Action } from "../../action/action.ts"
import type { BulkResult } from "../../action/bulk.ts"
import { Granularity, LiveStatus } from "../../async/constants.ts"
import { TargetKind } from "../../core/constants.ts"
import { isFunction, isString } from "../../core/guards.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { RefusalSubject, refuseUnknown } from "../../core/refusal.ts"
import { type Decision, isAllowed, unavailableError } from "../../core/decision.ts"
import { defineLive } from "../../live/live.ts"
import {
  NotificationSyncType,
  SnoozePreset,
  type Notification,
  type NotificationArrival,
  type NotificationCounts,
  type NotificationFilter,
} from "../../notifications/notification-types.ts"
import { NotificationAct, type Notifications } from "../../notifications/notifications.ts"
import { snoozeUntil } from "../../notifications/snooze.ts"
import { sessionScope } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { changeCachedRows, restoreCache } from "../optimistic.ts"
import { politeInterval, politeRead } from "../polling.ts"
import { useLive } from "./use-live.ts"
import { useNotificationArrivals } from "./use-notification-arrivals.ts"
import { useNow } from "./use-now.ts"
import { invalidateResource } from "../resource-cache.ts"
import { useResourceFeed } from "./use-resource-feed.ts"
import { actionLabelsOf } from "../../i18n/labels.ts"

export type UseNotificationsOptions<Kind extends string> = {
  enabled?: boolean | undefined
  /** The inbox (`{ archived: false }`) by default. */
  filter?: NotificationFilter<Kind> | undefined
  /** Default 20. */
  size?: number | undefined
  /**
   * The ones that arrived since the last read, unseen and not muted, once across the app's tabs: a visible tab gets
   * them and tells the others. The first read arrives nothing. `shouldToast` tells which of them toast.
   */
  onArrive?: ((arrived: readonly Notification<Kind>[], context: NotificationArrival) => void) | undefined
  /**
   * Hidden tabs get them too, still once across the tabs: for a system notification while the person is elsewhere.
   * Only what a hidden tab hears reaches it: a live stream pushes, polling waits until the tab shows. Default false.
   */
  arriveWhileHidden?: boolean | undefined
}

/** One id or several. */
export type NotificationIdsInput = string | readonly string[]

export type NotificationsState<Kind extends string> = {
  /** Newest first, each once; one archived or snoozed here leaves the inbox at once. */
  rows: readonly Notification<Kind>[]
  hasMore: boolean
  loadMore(): void
  isLoading: boolean
  isFetching: boolean
  error: ServiceError | undefined
  /** What the bell's badge counts. `undefined` until read. */
  unseen: number | undefined
  unread: number | undefined
  /** `undefined` without `backend.live`. */
  liveStatus: LiveStatus | undefined
  /** What a person reads while the stream reconnects. */
  liveErrorText: string | undefined
  /** Marks every shown one seen (`until` the newest); true at once when none is unseen. */
  markSeen(): Promise<true>
  /** Each act resolves true when they're already there, and rejects an id it doesn't show with why. */
  markRead(ids: NotificationIdsInput): Promise<true>
  markUnread(ids: NotificationIdsInput): Promise<true>
  /** Up to the newest shown, so one arriving meanwhile stays unread. */
  markAllRead(): Promise<true>
  /** Deletes them for good; they leave the list at once. */
  remove(ids: NotificationIdsInput): Promise<true>
  /** Deletes every one in this list's box (the inbox or the archived ones) up to the newest shown. */
  removeAll(): Promise<true>
  /** Whether the backend has the act; an act it lacks rejects with why. */
  supports(act: NotificationAct): boolean
  archive(ids: NotificationIdsInput): Promise<true>
  unarchive(ids: NotificationIdsInput): Promise<true>
  /** Until a time (ISO text, a `Date`) or a `SnoozePreset`. */
  snooze(ids: NotificationIdsInput, until: string | Date | SnoozePreset): Promise<true>
  checkOpen(notification: Notification<Kind>): Decision
  /**
   * Marks it read and goes to its path with the `DataLayer`'s router, or through the definition's `open`; rejects with
   * why `checkOpen` refuses, and with the error of a failed `open`.
   */
  open(notification: Notification<Kind>): Promise<true>
  pathOf(notification: Notification<Kind>): string | undefined
  refetch: () => void
}

const inbox = { archived: false } as const

const listOf = (ids: NotificationIdsInput): readonly string[] => (isString(ids) ? [ids] : ids)

const presets = new Set<string>(Object.values(SnoozePreset))
const isPreset = (value: unknown): value is SnoozePreset => isString(value) && presets.has(value)

function untilOf(until: string | Date | SnoozePreset): string {
  if (until instanceof Date) return until.toISOString()
  return isPreset(until) ? snoozeUntil(until) : until
}

const clamp = (value: number) => Math.max(0, value)

const stamp = () => new Date().toISOString()

/**
 * A notification inbox: the feed (polled as the resource refreshes, or pushed by `backend.live`), the unseen and
 * unread counts, and every act with its change shown at once and put back if it fails. Reads, archives and toasts
 * shown reach the other tabs.
 */
export function useNotifications<Kind extends string>(
  notifications: Notifications<Kind>,
  options: UseNotificationsOptions<Kind> = {},
): NotificationsState<Kind> {
  const layer = useDataLayer()
  const { session, errors, locale } = layer
  const labels = actionLabelsOf(locale)
  const client = useQueryClient()
  const definition = useMemo(() => notifications.in(locale), [notifications, locale])
  const { resource, actions } = definition
  const enabled = options.enabled !== false
  const filter = options.filter ?? inbox
  const fallbackLive = useMemo(
    () => notifications.live ?? defineLive(resource, { subscribe: () => undefined }),
    [notifications, resource],
  )
  const live = useLive(fallbackLive, { enabled: enabled && notifications.live !== undefined })
  const pushed = notifications.live !== undefined && live.status === LiveStatus.live
  const feed = useResourceFeed(resource, {
    filter,
    size: options.size ?? 20,
    enabled,
    ...(pushed ? { refresh: { interval: false } } : {}),
  })
  const scope = sessionScope(session)
  const countsKey = useMemo(() => [...resource.queryKey, "counts", scope], [resource, scope])
  const policy = resource.refresh
  const counts = useQuery<NotificationCounts>({
    queryKey: countsKey,
    queryFn: (context) => politeRead(context, () => notifications.counts({ session, errors, signal: context.signal })),
    enabled,
    retry: false,
    staleTime: policy.staleTime,
    refetchOnWindowFocus: policy.onFocus,
    refetchOnReconnect: policy.onReconnect,
    refetchInterval: politeInterval(pushed ? false : policy.interval),
  })

  const now = useNow(Granularity.minute)
  const [removed, setRemoved] = useState<ReadonlySet<string>>(() => new Set())
  const rows = useMemo(
    () =>
      feed.rows.filter(
        (row) =>
          !removed.has(row.id) &&
          (filter.archived === true
            ? definition.isArchived(row)
            : !definition.isArchived(row) && (now === undefined || !definition.isSnoozed(row, now))),
      ),
    [feed.rows, filter.archived, definition, now, removed],
  )

  useEffect(() => {
    if (!enabled) return undefined
    const detach = notifications.attach()
    const stop = notifications.onSync((sync) => {
      if (sync.type === NotificationSyncType.changed) void invalidateResource(client, resource)
    })
    return () => {
      stop()
      detach()
    }
  }, [notifications, client, resource, enabled])

  const sawUntil = useNotificationArrivals(notifications, definition, feed, options)

  const run = { session, errors }

  async function perform(
    changed: readonly Notification<Kind>[],
    patch: (row: Notification<Kind>) => Notification<Kind>,
    countPatch: (counts: NotificationCounts) => NotificationCounts,
    call: () => Promise<unknown>,
  ): Promise<true> {
    const snapshot = await changeCachedRows<Notification<Kind>, string>(
      client,
      resource,
      changed.map((row) => row.id),
      patch,
    )
    const before = client.getQueryData<NotificationCounts>(countsKey)
    if (before) client.setQueryData<NotificationCounts>(countsKey, countPatch(before))
    try {
      await call()
    } catch (error) {
      restoreCache(client, snapshot)
      client.setQueryData(countsKey, before)
      throw error
    }
    notifications.announce({ type: NotificationSyncType.changed })
    await invalidateResource(client, resource)
    return true
  }

  function offered(act: NotificationAct) {
    const allowed = definition.checkAct(act)
    if (!isAllowed(allowed)) throw unavailableError(act, allowed.reason)
  }

  function find(action: string, ids: NotificationIdsInput) {
    return listOf(ids).map((id) => {
      const row = feed.rows.find((entry) => entry.id === id)
      if (!row) throw unavailableError(action, refuseUnknown(RefusalSubject.notification, id).reason)
      return row
    })
  }

  const unseenOf = (list: readonly Notification<Kind>[]) => list.filter(definition.isUnseen).length
  const unreadOf = (list: readonly Notification<Kind>[]) => list.filter(definition.isUnread).length

  function rowAct(
    act: NotificationAct,
    action: Action<Notification<Kind>, void, BulkResult<Notification<Kind>>>,
    pending: (row: Notification<Kind>) => boolean,
    direction: 1 | -1,
  ) {
    return (ids: NotificationIdsInput): Promise<true> => {
      offered(act)
      const targets = find(action.id, ids).filter(pending)
      if (targets.length === 0) return Promise.resolve(true)
      const shift = direction * unreadOf(targets)
      const unseenShift = direction === -1 ? -unseenOf(targets) : 0
      const optimistic = action.options.optimistic
      return perform(
        targets,
        (row) => optimistic?.(row) ?? row,
        (current) => ({ unread: clamp(current.unread + shift), unseen: clamp(current.unseen + unseenShift) }),
        () => runGoverned(action, { kind: TargetKind.rows, rows: targets }, undefined, run),
      )
    }
  }

  const markRead = rowAct(NotificationAct.markRead, actions.markRead, definition.isUnread, -1)
  const archive = rowAct(NotificationAct.archive, actions.archive, (row) => !definition.isArchived(row), -1)

  async function removing(targets: readonly Notification<Kind>[], call: () => Promise<unknown>): Promise<true> {
    const ids = targets.map((row) => row.id)
    const without = (current: ReadonlySet<string>, add: boolean) => {
      const next = new Set(current)
      for (const id of ids)
        if (add) next.add(id)
        else next.delete(id)
      return next
    }
    setRemoved((current) => without(current, true))
    const before = client.getQueryData<NotificationCounts>(countsKey)
    if (before)
      client.setQueryData<NotificationCounts>(countsKey, {
        unread: clamp(before.unread - unreadOf(targets.filter((row) => !definition.isArchived(row)))),
        unseen: clamp(before.unseen - unseenOf(targets.filter((row) => !definition.isArchived(row)))),
      })
    try {
      await call()
    } catch (error) {
      setRemoved((current) => without(current, false))
      client.setQueryData(countsKey, before)
      throw error
    }
    notifications.announce({ type: NotificationSyncType.changed })
    await invalidateResource(client, resource)
    setRemoved((current) => without(current, false))
    return true
  }

  const newestShown = () =>
    rows.reduce<string | undefined>((max, row) => (max === undefined || row.at > max ? row.at : max), undefined)

  function untilAct(
    act: NotificationAct,
    action: Action<Notification<Kind>, { until: string }, void>,
    reads: boolean,
    patch: (row: Notification<Kind>) => Notification<Kind>,
  ) {
    const pending = reads ? definition.isUnread : definition.isUnseen
    return (): Promise<true> => {
      offered(act)
      const until = newestShown()
      if (until === undefined) return Promise.resolve(true)
      const targets = feed.rows.filter((row) => row.at <= until && pending(row))
      if (targets.length === 0) return Promise.resolve(true)
      if (!reads) sawUntil(until)
      const unseen = unseenOf(targets)
      const unread = reads ? unreadOf(targets) : 0
      return perform(
        targets,
        patch,
        (current) => ({ unseen: clamp(current.unseen - unseen), unread: clamp(current.unread - unread) }),
        () => runGoverned(action, { kind: TargetKind.none }, { until }, run),
      )
    }
  }

  return {
    rows,
    hasMore: feed.hasMore,
    loadMore: feed.loadMore,
    isLoading: feed.isLoading,
    isFetching: feed.isFetching,
    error: feed.error ?? (counts.error === null ? undefined : toServiceError(counts.error)),
    unseen: counts.data?.unseen,
    unread: counts.data?.unread,
    liveStatus: notifications.live === undefined ? undefined : live.status,
    liveErrorText: live.errorText,
    markSeen: untilAct(NotificationAct.markSeen, actions.markSeen, false, (row) => ({
      ...row,
      seenAt: row.seenAt ?? stamp(),
    })),
    markRead,
    markUnread: rowAct(NotificationAct.markUnread, actions.markUnread, (row) => !definition.isUnread(row), 1),
    markAllRead: untilAct(NotificationAct.markAllRead, actions.markAllRead, true, (row) => ({
      ...row,
      readAt: row.readAt ?? stamp(),
      seenAt: row.seenAt ?? stamp(),
    })),
    archive,
    unarchive: rowAct(NotificationAct.unarchive, actions.unarchive, definition.isArchived, 1),
    remove(ids) {
      offered(NotificationAct.remove)
      const targets = find(actions.remove.id, ids)
      if (targets.length === 0) return Promise.resolve(true)
      return removing(targets, () =>
        runGoverned(actions.remove, { kind: TargetKind.rows, rows: targets }, undefined, run),
      )
    },
    removeAll() {
      offered(NotificationAct.removeAll)
      const until = newestShown()
      if (until === undefined) return Promise.resolve(true)
      const targets = rows.filter((row) => row.at <= until)
      const archived = filter.archived === true
      return removing(targets, () =>
        runGoverned(actions.removeAll, { kind: TargetKind.none }, { until, ...(archived ? { archived } : {}) }, run),
      )
    },
    supports: (act) => definition.supports(act),
    snooze(ids, when) {
      offered(NotificationAct.snooze)
      const until = untilOf(when)
      const targets = find(actions.snooze.id, ids).filter((row) => row.snoozedUntil !== until)
      if (targets.length === 0) return Promise.resolve(true)
      return perform(
        targets,
        (row) => ({ ...row, snoozedUntil: until }),
        (current) => ({
          unread: clamp(current.unread - unreadOf(targets)),
          unseen: clamp(current.unseen - unseenOf(targets)),
        }),
        () => runGoverned(actions.snooze, { kind: TargetKind.rows, rows: targets }, { until }, run),
      )
    },
    checkOpen: (notification) => definition.checkOpen(notification, { session, notAllowed: labels.notAllowed }),
    async open(notification) {
      const allowed = definition.checkOpen(notification, { session, notAllowed: labels.notAllowed })
      if (!isAllowed(allowed)) throw unavailableError("open", allowed.reason)
      const path = definition.pathOf(notification) ?? ""
      if (definition.isUnread(notification) && feed.rows.some((row) => row.id === notification.id))
        await markRead(notification.id)
      else if (definition.isUnread(notification))
        await runGoverned(actions.markRead, { kind: TargetKind.row, row: notification }, undefined, run)
      const given = notifications.options.nav
      const nav = isFunction(given) ? given() : given
      await definition.goTo(notification, { router: layer.router ?? nav?.router, nav, path })
      return true
    },
    pathOf: (notification) => definition.pathOf(notification),
    refetch() {
      feed.refetch()
      void counts.refetch()
    },
  }
}
