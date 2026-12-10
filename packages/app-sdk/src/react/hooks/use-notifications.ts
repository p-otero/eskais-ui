"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useEffectEvent, useMemo, useRef } from "react"

import type { Action } from "../../action/action.ts"
import { Granularity, LiveStatus } from "../../async/constants.ts"
import { isPageHidden } from "../../async/wait.ts"
import { ActionTargetKind } from "../../core/constants.ts"
import { isFunction, isString } from "../../core/guards.ts"
import { toServiceError, type ServiceError } from "../../core/errors.ts"
import { unavailableError, type Allowed } from "../../core/refusal.ts"
import { defineLive } from "../../live/live.ts"
import {
  NotificationSyncType,
  SnoozePreset,
  type Notification,
  type NotificationCounts,
  type NotificationFilter,
} from "../../notifications/notification-types.ts"
import type { Notifications } from "../../notifications/notifications.ts"
import { snoozeUntil } from "../../notifications/snooze.ts"
import { sessionScope } from "../../session/scope.ts"
import { useDataLayer } from "../data-layer.tsx"
import { changeCachedRows, restoreCache } from "../optimistic.ts"
import { politeInterval, politeRead } from "../polling.ts"
import { useLive } from "./use-live.ts"
import { useNow } from "./use-now.ts"
import { invalidateResource } from "./use-resource.ts"
import { useResourceFeed } from "./use-resource-feed.ts"

export type NotificationsHookOptions<Kind extends string> = {
  enabled?: boolean | undefined
  /** The inbox (`{ archived: false }`) by default. */
  filter?: NotificationFilter<Kind> | undefined
  /** Default 20. */
  size?: number | undefined
  /**
   * The ones that arrived since the last read, unseen and not muted, once across the app's tabs: only a visible tab
   * gets them, and it tells the others. The first read arrives nothing.
   */
  onArrive?: ((arrived: readonly Notification<Kind>[]) => void) | undefined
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
  archive(ids: NotificationIdsInput): Promise<true>
  unarchive(ids: NotificationIdsInput): Promise<true>
  /** Until a time (ISO text, a `Date`) or a `SnoozePreset`. */
  snooze(ids: NotificationIdsInput, until: string | Date | SnoozePreset): Promise<true>
  checkOpen(notification: Notification<Kind>): Allowed
  /** Marks it read and goes to its path with the `DataLayer`'s router; rejects with why `checkOpen` refuses. */
  open(notification: Notification<Kind>): Promise<true>
  pathOf(notification: Notification<Kind>): string | undefined
  refetch(): void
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
  options: NotificationsHookOptions<Kind> = {},
): NotificationsState<Kind> {
  const layer = useDataLayer()
  const { session, errors, labels, i18n } = layer
  const client = useQueryClient()
  const definition = useMemo(() => notifications.in(i18n), [notifications, i18n])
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
  const rows = useMemo(
    () =>
      feed.rows.filter((row) =>
        filter.archived === true
          ? definition.isArchived(row)
          : !definition.isArchived(row) && (now === undefined || !definition.isSnoozed(row, now)),
      ),
    [feed.rows, filter.archived, definition, now],
  )

  const known = useRef<Set<string> | undefined>(undefined)
  const seenUntil = useRef<string | undefined>(undefined)
  const listens = options.onArrive !== undefined
  const arrive = useEffectEvent((arrived: readonly Notification<Kind>[]) => options.onArrive?.(arrived))

  useEffect(() => {
    if (!enabled) return undefined
    const detach = notifications.attach()
    const stop = notifications.onSync((sync) => {
      if (sync.type === NotificationSyncType.arrived) {
        for (const id of sync.ids ?? []) known.current?.add(id)
        return
      }
      void invalidateResource(client, resource)
    })
    return () => {
      stop()
      detach()
    }
  }, [notifications, client, resource, enabled])

  useEffect(() => {
    if (!listens || feed.isLoading || feed.error !== undefined) return
    if (known.current === undefined) {
      known.current = new Set(feed.rows.map((row) => row.id))
      return
    }
    const seen = known.current
    const fresh = feed.rows.filter(
      (row) =>
        !seen.has(row.id) &&
        definition.isUnseen(row) &&
        (seenUntil.current === undefined || row.at > seenUntil.current),
    )
    for (const row of feed.rows) seen.add(row.id)
    if (fresh.length === 0 || isPageHidden()) return
    const shown = fresh.filter((row) => definition.shouldToast(row))
    if (shown.length === 0) return
    notifications.announce({ type: NotificationSyncType.arrived, ids: shown.map((row) => row.id) })
    arrive(shown)
  }, [listens, feed.rows, feed.isLoading, feed.error, definition, notifications])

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

  function find(action: string, ids: NotificationIdsInput) {
    return listOf(ids).map((id) => {
      const row = feed.rows.find((entry) => entry.id === id)
      if (!row) throw unavailableError(action, `there's no notification ${id} on show`)
      return row
    })
  }

  const unseenOf = (list: readonly Notification<Kind>[]) => list.filter(definition.isUnseen).length
  const unreadOf = (list: readonly Notification<Kind>[]) => list.filter(definition.isUnread).length

  function rowAct(
    action: Action<Notification<Kind>, void, void>,
    pending: (row: Notification<Kind>) => boolean,
    direction: 1 | -1,
  ) {
    return (ids: NotificationIdsInput): Promise<true> => {
      const targets = find(action.id, ids).filter(pending)
      if (targets.length === 0) return Promise.resolve(true)
      const shift = direction * unreadOf(targets)
      const unseenShift = direction === -1 ? -unseenOf(targets) : 0
      const optimistic = action.options.optimistic
      return perform(
        targets,
        (row) => optimistic?.(row) ?? row,
        (current) => ({ unread: clamp(current.unread + shift), unseen: clamp(current.unseen + unseenShift) }),
        () => action.execute({ kind: ActionTargetKind.rows, rows: targets }, undefined, run),
      )
    }
  }

  const markRead = rowAct(actions.markRead, definition.isUnread, -1)
  const archive = rowAct(actions.archive, (row) => !definition.isArchived(row), -1)

  const newestShown = () =>
    rows.reduce<string | undefined>((max, row) => (max === undefined || row.at > max ? row.at : max), undefined)

  function untilAct(
    action: Action<Notification<Kind>, { until: string }, void>,
    reads: boolean,
    patch: (row: Notification<Kind>) => Notification<Kind>,
  ) {
    const pending = reads ? definition.isUnread : definition.isUnseen
    return (): Promise<true> => {
      const until = newestShown()
      if (until === undefined) return Promise.resolve(true)
      const targets = feed.rows.filter((row) => row.at <= until && pending(row))
      if (targets.length === 0) return Promise.resolve(true)
      if (!reads) seenUntil.current = until
      const unseen = unseenOf(targets)
      const unread = reads ? unreadOf(targets) : 0
      return perform(
        targets,
        patch,
        (current) => ({ unseen: clamp(current.unseen - unseen), unread: clamp(current.unread - unread) }),
        () => action.execute({ kind: ActionTargetKind.none }, { until }, run),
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
    markSeen: untilAct(actions.markSeen, false, (row) => ({ ...row, seenAt: row.seenAt ?? stamp() })),
    markRead,
    markUnread: rowAct(actions.markUnread, (row) => !definition.isUnread(row), 1),
    markAllRead: untilAct(actions.markAllRead, true, (row) => ({
      ...row,
      readAt: row.readAt ?? stamp(),
      seenAt: row.seenAt ?? stamp(),
    })),
    archive,
    unarchive: rowAct(actions.unarchive, definition.isArchived, 1),
    snooze(ids, when) {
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
        () => actions.snooze.execute({ kind: ActionTargetKind.rows, rows: targets }, { until }, run),
      )
    },
    checkOpen: (notification) => definition.checkOpen(notification, { session, notAllowed: labels.notAllowed }),
    async open(notification) {
      const allowed = definition.checkOpen(notification, { session, notAllowed: labels.notAllowed })
      if (allowed !== true) throw unavailableError("open", allowed.reason)
      const path = definition.pathOf(notification) ?? ""
      if (definition.isUnread(notification) && feed.rows.some((row) => row.id === notification.id))
        await markRead(notification.id)
      else if (definition.isUnread(notification))
        await actions.markRead.execute({ kind: ActionTargetKind.row, row: notification }, undefined, run)
      const nav = notifications.options.nav
      ;(layer.router ?? (isFunction(nav) ? nav() : nav)?.router)?.navigate(path)
      return true
    },
    pathOf: (notification) => definition.pathOf(notification),
    refetch() {
      feed.refetch()
      void counts.refetch()
    },
  }
}
