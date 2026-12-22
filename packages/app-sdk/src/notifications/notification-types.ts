import type { AnyAction } from "../action/action.ts"
import type { CallContext, CheckContext, ResourceService, RunOptions } from "../core/contracts.ts"
import type { LiveOptions } from "../live/live.ts"
import type { RouterAdapter } from "../navigation/router.ts"
import type { Nav } from "../navigation/nav.ts"
import type { AnyResource, ToneName } from "../resource/resource-types.ts"
import type { ReadService } from "../services/read-only-service.ts"
import type { RegisteredIcon } from "../permissions/permissions.ts"

/** Which notifications a count counts: not yet shown in the bell, or not yet opened or marked read. */
export const NotificationCount = { unseen: "unseen", unread: "unread" } as const
export type NotificationCount = (typeof NotificationCount)[keyof typeof NotificationCount]

/** The bell's and the page's tabs: what's in the inbox, and what was archived. */
export const NotificationBox = { inbox: "inbox", archived: "archived" } as const
export type NotificationBox = (typeof NotificationBox)[keyof typeof NotificationBox]

/** The names of the server-sent events a notification stream sends. */
export const NotificationEvent = { notification: "notification", changed: "changed" } as const
export type NotificationEvent = (typeof NotificationEvent)[keyof typeof NotificationEvent]

/** When a snooze ends: in three hours, tomorrow at 8:00, or next Monday at 8:00, in the browser's time. */
export const SnoozePreset = { laterToday: "laterToday", tomorrow: "tomorrow", nextWeek: "nextWeek" } as const
export type SnoozePreset = (typeof SnoozePreset)[keyof typeof SnoozePreset]

/** What a tab tells the app's other tabs: a change, the ones it delivered, or a hidden tab's bid to deliver them. */
export const NotificationSyncType = { changed: "changed", arrived: "arrived", claimed: "claimed" } as const
export type NotificationSyncType = (typeof NotificationSyncType)[keyof typeof NotificationSyncType]

/** Where a notification leads: a record of a resource (by its key), or a path. */
export type NotificationLink = { resource: string; id: string | number; tab?: string | undefined } | { to: string }

/**
 * One notification as the server sends it, in JSON: times are ISO 8601 text. `seenAt` is set once the bell showed it,
 * `readAt` once it was opened or marked read.
 */
export type Notification<Kind extends string = string> = {
  id: string
  kind: Kind
  at: string
  seenAt?: string | null | undefined
  readAt?: string | null | undefined
  archivedAt?: string | null | undefined
  /** Out of the inbox until then. */
  snoozedUntil?: string | null | undefined
  /** What the catalog's title and body put in: `{ order }`, `{ count }`; `actor` is added from `actor.name`. */
  values?: Readonly<Record<string, unknown>> | undefined
  /** Shown when the catalog has no title for its kind. */
  title?: string | undefined
  body?: string | undefined
  link?: NotificationLink | undefined
  actor?: { id: string; name?: string | undefined } | undefined
  /** The ids of its kind's actions that still apply: an approval already decided lists none. All of them when absent. */
  actions?: readonly string[] | undefined
}

/** `archived` false (the default) is the inbox; snoozed ones stay out of it until their time. */
export type NotificationFilter<Kind extends string = string> = {
  archived?: boolean | undefined
  read?: boolean | undefined
  unseen?: boolean | undefined
  kind?: readonly Kind[] | undefined
}

export type NotificationCounts = { unseen: number; unread: number }

/** A kind's own link: a path, or a record of a resource. */
export type NotificationTarget = string | { resource: AnyResource; id: unknown; tab?: string | undefined }

export type NotificationKind<Kind extends string = string> = {
  tone?: ToneName | undefined
  icon?: RegisteredIcon
  /** Whether one arriving shows a toast. Default true. */
  toast?: boolean | undefined
  /** Over the notification's own `link`. */
  link?: ((notification: Notification<Kind>) => NotificationTarget | undefined) | undefined
  /**
   * `defineAction`s on the linked record (approve, reject) that run from the bell and the page with their own checks,
   * confirmation and agent tools. The notification's `actions` narrows them by id.
   */
  actions?: readonly AnyAction[] | undefined
}

export type NotificationKinds<Kind extends string> = { readonly [K in Kind]: NotificationKind<Kind> }

/** The ids a notification act changes, or everything up to `until` (the newest one shown). */
export type NotificationIds = { ids: readonly string[] }
export type NotificationUntil = { until: string }
/** Every one in a box up to `until`: the inbox (snoozed ones stay) by default, the archived ones with `archived`. */
export type NotificationRemoveAll = NotificationUntil & { archived?: boolean | undefined }

/**
 * What a notifications backend does. `restNotifications` and `springNotifications` write one for an HTTP API, and
 * `memoryNotifications` one in memory. The server scopes every call to the signed-in user and honours their mutes.
 */
export type NotificationsBackend<Kind extends string = string> = NotificationActs<Kind> & {
  /** Pushes new notifications and changes from other devices; without it the bell polls. */
  live?: LiveOptions<Notification<Kind>, string> | undefined
}

/**
 * The reads and acts a backend and a server store share. Only `markRead` is required: the bell and the page leave out
 * what a backend lacks, and its act refuses with why. Without `markSeen` nothing is ever seen, so the badge and
 * `unseen` count the unread ones.
 */
export type NotificationActs<Kind extends string = string> = {
  service: ReadService<Notification<Kind>, string, NotificationFilter<Kind>> & {
    list: ResourceService<Notification<Kind>, string, NotificationFilter<Kind>>["list"]
    get: ResourceService<Notification<Kind>, string, NotificationFilter<Kind>>["get"]
  }
  /** Both counts in one call; two `service.count` calls by default. */
  counts?: ((context: CallContext) => Promise<NotificationCounts>) | undefined
  markRead(input: NotificationIds | NotificationUntil, context: CallContext): Promise<void>
  markSeen?: ((input: NotificationUntil, context: CallContext) => Promise<void>) | undefined
  markUnread?: ((input: NotificationIds, context: CallContext) => Promise<void>) | undefined
  archive?: ((input: NotificationIds, context: CallContext) => Promise<void>) | undefined
  unarchive?: ((input: NotificationIds, context: CallContext) => Promise<void>) | undefined
  snooze?: ((input: NotificationIds & NotificationUntil, context: CallContext) => Promise<void>) | undefined
  /** Deletes them for good. */
  remove?: ((input: NotificationIds, context: CallContext) => Promise<void>) | undefined
  removeAll?: ((input: NotificationRemoveAll, context: CallContext) => Promise<void>) | undefined
}

/** What `checkOpen` asks with: the nav whose `checkPath` decides, over the definition's own. */
export type NotificationCheckContext = CheckContext & { nav?: Nav | undefined }

/** What `open` goes with: it checks, marks it read, then navigates with `router`. */
export type NotificationOpenOptions = RunOptions &
  NotificationCheckContext & {
    router?: RouterAdapter | undefined
  }

/** What the definition's own `open` gets in place of the navigation: the router, the nav and where it leads. */
export type NotificationOpenContext = {
  router: RouterAdapter | undefined
  nav: Nav | undefined
  /** `pathOf(notification)`, already checked against the nav. */
  path: string
}

/** What one tab tells the others: something changed (read, seen, archived), which ones it delivered, or a bid. */
export type NotificationSync = {
  type: NotificationSyncType
  ids?: readonly string[] | undefined
  /** A hidden tab's bid to deliver `ids`: the lowest delivers. */
  token?: string | undefined
}

/** Where a batch arrived: a hidden tab, or a visible one behind another window, calls for a system notification. */
export type NotificationArrival = { hidden: boolean; focused: boolean }

/** One server-sent event of a notification stream: its `event:` name and its JSON `data`. */
export type NotificationStreamEvent = { event: NotificationEvent; data: unknown }

/**
 * What `notificationsHandler` serves on the server: the backend's acts, with the request's session in each context,
 * and `stream` for `GET <base>/stream`. A route whose act the store lacks answers 404.
 */
export type NotificationStore<Kind extends string = string> = NotificationActs<Kind> & {
  /** Sends each change for the context's session; returns the stop. Without it the stream only beats. */
  stream?: ((send: (event: NotificationStreamEvent) => void, context: CallContext) => () => void) | undefined
}
