import { LiveEventType, PagePositionKind, ServiceErrorKind, TotalKind } from "../core/constants.ts"
import type { CallContext, CountContext, ResourceService } from "../core/contracts.ts"
import { ServiceFailure, serviceError, toServiceError } from "../core/errors.ts"
import { isFunction, isNumber, isRecord, isString } from "../core/guards.ts"
import { ErrorFormat, errorParserOf, readHttpFailure, type ErrorParser } from "../errors/formats.ts"
import type { RetryOptions } from "../errors/define-errors.ts"
import { eventSourceLive, type EventSourceLiveOptions } from "../live/event-source-live.ts"
import type { LiveEvent } from "../live/live.ts"
import { HttpMethod, restService } from "../services/rest-service.ts"
import { springService } from "../services/spring-service.ts"
import { NotificationAct } from "./notification-actions.ts"
import {
  NotificationEvent,
  type Notification,
  type NotificationCounts,
  type NotificationFilter,
  type NotificationsBackend,
} from "./notification-types.ts"

/** Each endpoint's path when it isn't `<base>/<name>`: `{ stream: "/events/notifications" }`. */
export type NotificationPaths = {
  count?: string
  seen?: string
  read?: string
  unread?: string
  archive?: string
  unarchive?: string
  snooze?: string
  stream?: string
  /** `DELETE` with `{ ids }` or `{ until, archived? }`; `<base>` itself by default. */
  remove?: string
}

export type RestNotificationsOptions = {
  fetch?: typeof fetch | undefined
  /** Over the built-in ones; `session.token()` goes as `Authorization: Bearer …` unless set here. */
  headers?: ((context: CallContext) => Record<string, string> | Promise<Record<string, string>>) | undefined
  /** How the backend writes errors: `ErrorFormat.auto` by default. */
  errorFormat?: ErrorFormat | ErrorParser | undefined
  paths?: NotificationPaths | undefined
  /** `false` when the backend has no stream: the bell polls. */
  stream?: boolean | undefined
  /** Sends cookies with the stream to another origin. */
  withCredentials?: boolean | undefined
  /** The `EventSource` the stream opens; the browser's by default. */
  openStream?: EventSourceLiveOptions<Notification, string>["open"]
  /** How the stream subscribes again after it drops. */
  retry?: RetryOptions | undefined
  /**
   * The acts the API has besides `markRead`: `markSeen`, `markUnread`, `archive`, `unarchive` and `snooze` by
   * default. List `remove` and `removeAll` when it answers `DELETE`.
   */
  supports?: readonly NotificationAct[] | undefined
}

const defaultActs: readonly NotificationAct[] = [
  NotificationAct.markSeen,
  NotificationAct.markUnread,
  NotificationAct.archive,
  NotificationAct.unarchive,
  NotificationAct.snooze,
]

/** Whether a value read from JSON has a notification's `id`, `kind` and `at`. */
export function isNotification<Kind extends string = string>(value: unknown): value is Notification<Kind> {
  return isRecord(value) && isString(value.id) && isString(value.kind) && isString(value.at)
}

function countsOf(raw: unknown): NotificationCounts {
  if (isRecord(raw) && isNumber(raw.unseen) && isNumber(raw.unread)) return { unseen: raw.unseen, unread: raw.unread }
  throw new ServiceFailure(
    serviceError(ServiceErrorKind.server, "The count endpoint didn't answer { unseen, unread }."),
  )
}

function notificationEvent<Kind extends string>(data: unknown): LiveEvent<Notification<Kind>, string> {
  return isNotification<Kind>(data) ? { type: LiveEventType.created, row: data } : { type: LiveEventType.invalidate }
}

const invalidate = () => ({ type: LiveEventType.invalidate }) as const

type ListService<Kind extends string> = ResourceService<Notification<Kind>, string, NotificationFilter<Kind>>

function notificationsBackend<Kind extends string>(
  base: string,
  options: RestNotificationsOptions,
  list: ListService<Kind>,
): NotificationsBackend<Kind> {
  const send = options.fetch ?? ((input, init) => fetch(input, init))
  const parseError = errorParserOf(options.errorFormat)
  const root = base.replace(/\/$/u, "")
  const paths = options.paths ?? {}
  const pathOf = (name: keyof NotificationPaths) => paths[name] ?? `${root}/${name}`

  async function call(method: HttpMethod, url: string, context: CallContext, body?: unknown): Promise<unknown> {
    const headers = new Headers({ accept: "application/json" })
    for (const [name, value] of Object.entries((await options.headers?.(context)) ?? {})) headers.set(name, value)
    const token = await context.session?.token?.()
    if (token !== undefined && !headers.has("authorization")) headers.set("authorization", `Bearer ${token}`)
    if (body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json")
    let response: Response
    try {
      response = await send(url, {
        method,
        headers,
        signal: context.signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    } catch (error) {
      throw new ServiceFailure(toServiceError(error))
    }
    if (!response.ok) throw new ServiceFailure(parseError(await readHttpFailure(response)))
    const text = await response.text()
    return text === "" ? undefined : JSON.parse(text)
  }

  const post = (name: keyof NotificationPaths) => async (input: object, context: CallContext) => {
    await call(HttpMethod.post, pathOf(name), context, input)
  }
  const counts = async (context: CallContext) => countsOf(await call(HttpMethod.get, pathOf("count"), context))
  const supported = options.supports ?? defaultActs
  const has = (act: NotificationAct) => supported.includes(act)
  const remove = async (input: object, context: CallContext) => {
    await call(HttpMethod.delete, paths.remove ?? root, context, input)
  }

  return {
    service: {
      capabilities: list.capabilities,
      list: (query, context) => list.list(query, context),
      get: (id, context) => list.get(id, context),
      async count(filter: NotificationFilter<Kind>, context: CountContext) {
        const both = await counts(context)
        return filter.unseen === true ? both.unseen : both.unread
      },
    },
    counts,
    markRead: post("read"),
    ...(has(NotificationAct.markSeen) ? { markSeen: post("seen") } : {}),
    ...(has(NotificationAct.markUnread) ? { markUnread: post("unread") } : {}),
    ...(has(NotificationAct.archive) ? { archive: post("archive") } : {}),
    ...(has(NotificationAct.unarchive) ? { unarchive: post("unarchive") } : {}),
    ...(has(NotificationAct.snooze) ? { snooze: post("snooze") } : {}),
    ...(has(NotificationAct.remove) ? { remove: remove } : {}),
    ...(has(NotificationAct.removeAll) ? { removeAll: remove } : {}),
    ...(options.stream === false
      ? {}
      : {
          live: eventSourceLive<Notification<Kind>, string>({
            url: pathOf("stream"),
            events: {
              [NotificationEvent.notification]: notificationEvent<Kind>,
              [NotificationEvent.changed]: invalidate,
            },
            ...(options.withCredentials === undefined ? {} : { withCredentials: options.withCredentials }),
            ...(isFunction(options.openStream) ? { open: options.openStream } : {}),
            ...(options.retry === undefined ? {} : { retry: options.retry }),
          }),
        }),
  }
}

/**
 * A REST notifications backend at `base`: `GET <base>` (cursor pages) and `/count`, `POST <base>/seen`, `/read`,
 * `/unread`, `/archive`, `/unarchive`, `/snooze`, `DELETE <base>` (those `supports` lists) and `GET <base>/stream`.
 * The API reference has the JSON; the server scopes every call to the signed-in user and leaves out muted kinds.
 */
export function restNotifications<Kind extends string = string>(
  base: string,
  options: RestNotificationsOptions = {},
): NotificationsBackend<Kind> {
  const list = restService<Notification<Kind>, string, NotificationFilter<Kind>>(base, {
    position: PagePositionKind.cursor,
    total: TotalKind.none,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.headers === undefined ? {} : { headers: options.headers }),
    ...(options.errorFormat === undefined ? {} : { errorFormat: options.errorFormat }),
  })
  return notificationsBackend(base, options, list)
}

/**
 * `restNotifications` for Spring: the list is Spring Data's `Page<T>` (`?page=0&size=20&sort=at,desc`), errors are
 * `ProblemDetail`s, and the other endpoints are the same.
 */
export function springNotifications<Kind extends string = string>(
  base: string,
  options: RestNotificationsOptions = {},
): NotificationsBackend<Kind> {
  const list = springService<Notification<Kind>, string, NotificationFilter<Kind>>(base, {
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.headers === undefined ? {} : { headers: options.headers }),
    ...(options.errorFormat === undefined ? {} : { errorFormat: options.errorFormat }),
  })
  return notificationsBackend(base, { errorFormat: ErrorFormat.spring, ...options }, list)
}
