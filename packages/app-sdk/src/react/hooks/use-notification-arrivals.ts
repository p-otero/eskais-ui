"use client"

import { useEffect, useEffectEvent, useRef } from "react"

import { isPageHidden } from "../../async/wait.ts"
import { ValueType } from "../../core/constants.ts"
import type { ServiceError } from "../../core/errors.ts"
import {
  NotificationSyncType,
  type Notification,
  type NotificationArrival,
} from "../../notifications/notification-types.ts"
import type { Notifications } from "../../notifications/notifications.ts"

// Perf: long enough for a visible tab's word to cross a `BroadcastChannel`, short enough for a system notification.
const claimWindow = 250

const bid = () => Math.random().toString(36).slice(2)

const hasFocus = () => typeof document !== ValueType.undefined && document.hasFocus()

type Feed<Kind extends string> = {
  rows: readonly Notification<Kind>[]
  isLoading: boolean
  error: ServiceError | undefined
}

type ArrivalOptions<Kind extends string> = {
  onArrive?: ((arrived: readonly Notification<Kind>[], context: NotificationArrival) => void) | undefined
  arriveWhileHidden?: boolean | undefined
}

/**
 * Calls `onArrive` with what arrived since the last read, once across the tabs: a visible tab at once, and with
 * `arriveWhileHidden` the hidden tab whose bid is lowest. Returns what `markSeen` tells it: up to where it saw, nothing
 * arrives.
 */
export function useNotificationArrivals<Kind extends string>(
  notifications: Notifications<Kind>,
  definition: Notifications<Kind>,
  feed: Feed<Kind>,
  options: ArrivalOptions<Kind>,
): (until: string) => void {
  const known = useRef<Set<string> | undefined>(undefined)
  const claimTimers = useRef<Set<ReturnType<typeof setTimeout>> | undefined>(undefined)
  const seenUntil = useRef<string | undefined>(undefined)
  const delivered = useRef(new Set<string>())
  const bids = useRef(new Map<string, string>())
  const listens = options.onArrive !== undefined
  const whileHidden = options.arriveWhileHidden === true
  const arrive = useEffectEvent((arrived: readonly Notification<Kind>[]) => {
    const ids = arrived.map((row) => row.id)
    for (const id of ids) delivered.current.add(id)
    notifications.announce({ type: NotificationSyncType.arrived, ids })
    options.onArrive?.(arrived, { hidden: isPageHidden(), focused: hasFocus() })
  })

  useEffect(
    () =>
      notifications.onSync((sync) => {
        if (sync.type === NotificationSyncType.arrived)
          for (const id of sync.ids ?? []) {
            known.current?.add(id)
            delivered.current.add(id)
          }
        const token = sync.token
        if (sync.type !== NotificationSyncType.claimed || token === undefined) return
        for (const id of sync.ids ?? []) {
          const lowest = bids.current.get(id)
          if (lowest === undefined || token < lowest) bids.current.set(id, token)
        }
      }),
    [notifications],
  )

  useEffect(() => {
    if (!listens || !whileHidden) return undefined
    const timers = new Set<ReturnType<typeof setTimeout>>()
    claimTimers.current = timers
    return () => {
      for (const timer of timers) clearTimeout(timer)
      claimTimers.current = undefined
    }
  }, [listens, whileHidden])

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
    const wanted = fresh.filter((row) => !definition.isMuted(row.kind) && !delivered.current.has(row.id))
    if (wanted.length === 0) return
    if (!isPageHidden()) {
      arrive(wanted)
      return
    }
    const timers = claimTimers.current
    if (!whileHidden || !timers) return
    const token = bid()
    for (const row of wanted) {
      const lowest = bids.current.get(row.id)
      if (lowest === undefined || token < lowest) bids.current.set(row.id, token)
    }
    notifications.announce({ type: NotificationSyncType.claimed, ids: wanted.map((row) => row.id), token })
    const timer = setTimeout(() => {
      timers.delete(timer)
      const won = wanted.filter((row) => !delivered.current.has(row.id) && bids.current.get(row.id) === token)
      if (won.length > 0) arrive(won)
    }, claimWindow)
    timers.add(timer)
  }, [listens, whileHidden, feed.rows, feed.isLoading, feed.error, definition, notifications])

  return (until) => {
    seenUntil.current = until
  }
}
