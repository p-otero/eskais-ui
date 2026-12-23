import { defineAction, defineBulkAction, type Action } from "../action/action.ts"
import type { BulkResult } from "../action/bulk.ts"
import { ActionScope } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { unavailableError } from "../core/decision.ts"
import { ownText, registerEnglish } from "../i18n/current-locale.ts"
import { notificationsScreenEn } from "../i18n/catalog-en-parts.ts"
import { msg, type Locale } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import {
  NotificationCount,
  type Notification,
  type NotificationCounts,
  type NotificationFilter,
  type NotificationIds,
  type NotificationRemoveAll,
  type NotificationUntil,
  type NotificationsBackend,
} from "./notification-types.ts"

const english = { notificationsScreen: notificationsScreenEn }

/** The acts on notifications, each a `defineAction` whose id is `<notifications id>.<act>`. */
export const NotificationAct = {
  markSeen: "markSeen",
  markRead: "markRead",
  markUnread: "markUnread",
  markAllRead: "markAllRead",
  archive: "archive",
  unarchive: "unarchive",
  snooze: "snooze",
  remove: "remove",
  removeAll: "removeAll",
} as const
export type NotificationAct = (typeof NotificationAct)[keyof typeof NotificationAct]

type Row<Kind extends string> = Notification<Kind>

export type NotificationActions<Kind extends string> = {
  readonly markSeen: Action<Row<Kind>, NotificationUntil, void>
  readonly markRead: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly markUnread: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly markAllRead: Action<Row<Kind>, NotificationUntil, void>
  readonly archive: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly unarchive: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly snooze: Action<Row<Kind>, NotificationUntil, BulkResult<Row<Kind>>>
  readonly remove: Action<Row<Kind>, void, BulkResult<Row<Kind>>>
  readonly removeAll: Action<Row<Kind>, NotificationRemoveAll, void>
}

const isoNow = () => new Date().toISOString()

const idsOf = <Kind extends string>(rows: readonly Row<Kind>[]): NotificationIds => ({ ids: rows.map((row) => row.id) })

const actText =
  (act: NotificationAct) =>
  (_row: unknown, locale: Locale): string =>
    ownText(english, `notificationsScreen.${act}`, undefined, locale)

type Run<Input> = ((input: Input, context: CallContext) => Promise<void>) | undefined

export const unsupportedReason = (locale?: Locale) =>
  ownText(english, "notificationsScreen.unsupported", undefined, locale)

function actOf<Input>(act: NotificationAct, run: Run<Input>): (input: Input, context: CallContext) => Promise<void> {
  return run ?? (() => Promise.reject(unavailableError(act, unsupportedReason())))
}

export function supportsAct<Kind extends string>(backend: NotificationsBackend<Kind>, act: NotificationAct): boolean {
  if (act === NotificationAct.markRead || act === NotificationAct.markAllRead) return true
  return backend[act] !== undefined
}

export function notificationActionsOf<Kind extends string>(
  id: string,
  resource: AnyResource,
  backend: NotificationsBackend<Kind>,
): NotificationActions<Kind> {
  registerEnglish(english)
  const can = (act: NotificationAct) =>
    supportsAct(backend, act)
      ? {}
      : {
          can: () => ({
            allowed: false,
            reason: (_t: unknown, locale: Locale | undefined) => unsupportedReason(locale),
          }),
        }
  const rowAct = (act: NotificationAct, run: Run<NotificationIds>, optimistic?: (row: Row<Kind>) => Row<Kind>) => {
    const call = actOf(act, run)
    return defineBulkAction<Row<Kind>>(resource, {
      id: `${id}.${act}`,
      label: actText(act),
      success: false,
      ...can(act),
      ...(optimistic ? { optimistic } : {}),
      batch: async (rows, _input, context) => {
        await call(idsOf(rows), context)
      },
    })
  }
  const global = (act: NotificationAct, run: Run<NotificationUntil>) => {
    const call = actOf(act, run)
    return defineAction<Row<Kind>, NotificationUntil, void, never, typeof ActionScope.global>(resource, {
      id: `${id}.${act}`,
      label: actText(act),
      scope: ActionScope.global,
      success: false,
      ...can(act),
      run: (input, context) => call(input, context),
    })
  }
  const snooze = actOf(NotificationAct.snooze, backend.snooze)
  return {
    markSeen: global(NotificationAct.markSeen, backend.markSeen),
    markRead: rowAct(
      NotificationAct.markRead,
      (ids, context) => backend.markRead(ids, context),
      (row) => ({ ...row, readAt: row.readAt ?? isoNow(), seenAt: row.seenAt ?? isoNow() }),
    ),
    markUnread: rowAct(NotificationAct.markUnread, backend.markUnread, (row) => ({ ...row, readAt: null })),
    markAllRead: global(NotificationAct.markAllRead, (input, context) => backend.markRead(input, context)),
    archive: rowAct(NotificationAct.archive, backend.archive, (row) => ({
      ...row,
      archivedAt: row.archivedAt ?? isoNow(),
    })),
    unarchive: rowAct(NotificationAct.unarchive, backend.unarchive, (row) => ({ ...row, archivedAt: null })),
    snooze: defineBulkAction<Row<Kind>, NotificationUntil>(resource, {
      id: `${id}.${NotificationAct.snooze}`,
      label: actText(NotificationAct.snooze),
      success: false,
      ...can(NotificationAct.snooze),
      optimistic: (row, input) => ({ ...row, snoozedUntil: input.until }),
      batch: async (rows, input, context) => {
        await snooze({ ...idsOf(rows), until: input.until }, context)
      },
    }),
    remove: defineBulkAction<Row<Kind>>(resource, {
      id: `${id}.${NotificationAct.remove}`,
      label: actText(NotificationAct.remove),
      success: false,
      confirm: {
        tone: "destructive",
        title: msg("notificationsScreen.removeTitle"),
        description: msg("notificationsScreen.removeWarning"),
      },
      ...can(NotificationAct.remove),
      batch: async (rows, _input, context) => {
        await actOf(NotificationAct.remove, backend.remove)(idsOf(rows), context)
      },
    }),
    removeAll: global(NotificationAct.removeAll, backend.removeAll),
  }
}

export async function countBoth<Kind extends string>(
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

export function countFilter<Kind extends string>(count: NotificationCount, seen: boolean): NotificationFilter<Kind> {
  return count === NotificationCount.unseen && seen
    ? { archived: false, unseen: true }
    : { archived: false, read: false }
}
