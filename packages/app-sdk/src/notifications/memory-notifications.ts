import { sleep } from "../async/wait.ts"
import { CursorDirection, LiveEventType, PagePositionKind, ServiceErrorKind, TotalKind } from "../core/constants.ts"
import { isPagePosition, type CallContext } from "../core/contracts.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isString } from "../core/guards.ts"
import type { LiveEvent, LiveSink } from "../live/live.ts"
import { NotificationAct } from "./notification-actions.ts"
import {
  NotificationEvent,
  type Notification,
  type NotificationCounts,
  type NotificationFilter,
  type NotificationIds,
  type NotificationRemoveAll,
  type NotificationStreamEvent,
  type NotificationUntil,
  type NotificationsBackend,
} from "./notification-types.ts"

export type MemoryNotificationsOptions<Kind extends string> = {
  rows?: readonly Notification<Kind>[] | undefined
  /** Each call waits this long, in ms. Default 0. */
  latency?: number | undefined
  /** Default `Date.now`. */
  now?: (() => number) | undefined
  /** The acts it has besides `markRead`, to stand in for a backend that lacks some: every one by default. */
  supports?: readonly NotificationAct[] | undefined
}

export type MemoryNotifications<Kind extends string = string> = NotificationsBackend<Kind> & {
  /** Adds one, newest first, and pushes it to every live subscriber and stream. */
  push(notification: Notification<Kind>): void
  rows(): readonly Notification<Kind>[]
  /** What `notificationsHandler` streams: each change as a server-sent event. Returns the stop. */
  stream(send: (event: NotificationStreamEvent) => void, context: CallContext): () => void
}

const unset = (value: string | null | undefined) => value === undefined || value === null

/**
 * A notifications backend in memory, for demos, tests and a prototype before the API exists: filters, cursor pages,
 * counts, every act (or those `supports` lists), and live pushes of what `push` adds and the acts change.
 */
export function memoryNotifications<Kind extends string = string>(
  options: MemoryNotificationsOptions<Kind> = {},
): MemoryNotifications<Kind> {
  const now = options.now ?? Date.now
  let rows: Notification<Kind>[] = (options.rows ?? []).map((row) => structuredClone(row))
  const sinks = new Set<LiveSink<Notification<Kind>, string>>()
  const streams = new Set<(event: NotificationStreamEvent) => void>()

  const pause = (context: CallContext) => sleep(options.latency ?? 0, context.signal)
  const iso = () => new Date(now()).toISOString()
  const snoozed = (row: Notification<Kind>) => isString(row.snoozedUntil) && Date.parse(row.snoozedUntil) > now()
  const inInbox = (row: Notification<Kind>) => unset(row.archivedAt) && !snoozed(row)
  const sorted = () => rows.toSorted((a, b) => b.at.localeCompare(a.at))

  function matches(row: Notification<Kind>, filter: NotificationFilter<Kind>) {
    if (filter.archived === true ? unset(row.archivedAt) : !inInbox(row)) return false
    if (filter.read !== undefined && unset(row.readAt) === filter.read) return false
    if (filter.unseen === true && !(unset(row.seenAt) && unset(row.readAt))) return false
    return filter.kind === undefined || filter.kind.length === 0 || filter.kind.includes(row.kind)
  }

  function emit(events: readonly LiveEvent<Notification<Kind>, string>[], stream: NotificationStreamEvent) {
    for (const sink of sinks) sink.emit(events)
    for (const send of streams) send(stream)
  }

  function change(
    picked: (row: Notification<Kind>) => boolean,
    patch: (row: Notification<Kind>) => Notification<Kind>,
    event: NotificationEvent,
  ) {
    const changed: Notification<Kind>[] = []
    rows = rows.map((row) => {
      if (!picked(row)) return row
      const next = patch(row)
      changed.push(next)
      return next
    })
    if (changed.length === 0) return
    emit(
      changed.map((row) => ({ type: LiveEventType.updated, row: structuredClone(row) })),
      { event, data: { ids: changed.map((row) => row.id) } },
    )
  }

  function drop(picked: (row: Notification<Kind>) => boolean) {
    const gone = rows.filter(picked).map((row) => row.id)
    if (gone.length === 0) return
    rows = rows.filter((row) => !picked(row))
    emit(
      gone.map((id) => ({ type: LiveEventType.removed, id })),
      { event: NotificationEvent.changed, data: { ids: gone } },
    )
  }

  const byIds = (input: NotificationIds) => (row: Notification<Kind>) => input.ids.includes(row.id)
  const upTo = (input: NotificationUntil) => (row: Notification<Kind>) => row.at <= input.until

  const counts = (): NotificationCounts => {
    const inbox = rows.filter(inInbox)
    return {
      unseen: inbox.filter((row) => unset(row.seenAt) && unset(row.readAt)).length,
      unread: inbox.filter((row) => unset(row.readAt)).length,
    }
  }

  const acts = {
    async markSeen(input: NotificationUntil, context: CallContext) {
      await pause(context)
      change(
        (row) => upTo(input)(row) && unset(row.seenAt),
        (row) => ({ ...row, seenAt: iso() }),
        NotificationEvent.changed,
      )
    },
    async markUnread(input: NotificationIds, context: CallContext) {
      await pause(context)
      change(byIds(input), (row) => ({ ...row, readAt: null }), NotificationEvent.changed)
    },
    async archive(input: NotificationIds, context: CallContext) {
      await pause(context)
      change(byIds(input), (row) => ({ ...row, archivedAt: row.archivedAt ?? iso() }), NotificationEvent.changed)
    },
    async unarchive(input: NotificationIds, context: CallContext) {
      await pause(context)
      change(byIds(input), (row) => ({ ...row, archivedAt: null }), NotificationEvent.changed)
    },
    async snooze(input: NotificationIds & NotificationUntil, context: CallContext) {
      await pause(context)
      change(byIds(input), (row) => ({ ...row, snoozedUntil: input.until }), NotificationEvent.changed)
    },
    async remove(input: NotificationIds, context: CallContext) {
      await pause(context)
      drop(byIds(input))
    },
    async removeAll(input: NotificationRemoveAll, context: CallContext) {
      await pause(context)
      drop((row) => upTo(input)(row) && matches(row, { archived: input.archived === true }))
    },
  }
  const supported = options.supports
  const offered = Object.fromEntries(
    Object.entries(acts).filter(([act]) => supported === undefined || supported.some((entry) => entry === act)),
  )

  return {
    ...offered,
    service: {
      capabilities: { position: PagePositionKind.cursor, total: TotalKind.none },
      async list(query, context) {
        await pause(context)
        const all = sorted().filter((row) => matches(row, query.filter))
        const position = query.position
        const start = isPagePosition(position)
          ? (position.page - 1) * query.size
          : position.cursor === null || position.direction === CursorDirection.backward
            ? 0
            : Number(position.cursor)
        const items = all.slice(start, start + query.size).map((row) => structuredClone(row))
        const next = start + query.size
        return { items, hasMore: next < all.length, nextCursor: next < all.length ? String(next) : null }
      },
      async get(id, context) {
        await pause(context)
        const row = rows.find((entry) => entry.id === id)
        if (!row) throw new ServiceFailure(serviceError(ServiceErrorKind.notFound, `There is no notification ${id}.`))
        return structuredClone(row)
      },
      async count(filter, context) {
        await pause(context)
        return filter.unseen === true ? counts().unseen : counts().unread
      },
    },
    async counts(context) {
      await pause(context)
      return counts()
    },
    async markRead(input, context) {
      await pause(context)
      const picked = "ids" in input ? byIds(input) : upTo(input)
      change(
        (row) => picked(row) && unset(row.readAt),
        (row) => ({ ...row, readAt: iso(), seenAt: row.seenAt ?? iso() }),
        NotificationEvent.changed,
      )
    },
    live: {
      subscribe(sink) {
        sinks.add(sink)
        sink.ready()
        return () => {
          sinks.delete(sink)
        }
      },
      coalesce: 0,
    },
    push(notification) {
      rows = [structuredClone(notification), ...rows.filter((row) => row.id !== notification.id)]
      emit([{ type: LiveEventType.created, row: structuredClone(notification) }], {
        event: NotificationEvent.notification,
        data: notification,
      })
    },
    rows: () => sorted(),
    stream(send) {
      streams.add(send)
      return () => {
        streams.delete(send)
      }
    },
  }
}
