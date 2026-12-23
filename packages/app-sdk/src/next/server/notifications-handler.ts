import { CursorDirection, ErrorReason, ServiceErrorKind } from "../../core/constants.ts"
import type { CallContext } from "../../core/contracts.ts"
import { ServiceFailure, serviceError } from "../../core/errors.ts"
import { isRecord, isString } from "../../core/guards.ts"
import { handlerEn } from "../../i18n/catalog-en-refusals.ts"
import { ownText } from "../../i18n/current-locale.ts"
import type { MessageValues } from "../../i18n/format.ts"
import type { NotificationFilter, NotificationStore } from "../../notifications/notification-types.ts"
import type { Session } from "../../session/session.ts"
import { eventStream } from "./event-stream.ts"
import { problemResponse, safeError, type NextRouteContext, type RouteHandler } from "./handler.ts"
import { isSignedIn } from "./session-guard.ts"

export type NotificationsHandlerOptions<Kind extends string = string> = {
  /** Where the notifications live on the server; each call gets the request's session in its context. */
  store: NotificationStore<Kind>
  session?: (() => Session | undefined | Promise<Session | undefined>) | undefined
  /** A request without a signed-in session answers 401. Default true: an inbox is always someone's. */
  requireSignIn?: boolean | undefined
  /** The catch-all route param after the base: `path` for `[[...path]]`, the default. */
  param?: string | undefined
  /** Default 100. */
  maxPageSize?: number | undefined
  /** How often the stream beats, in ms. Default 15 000. */
  heartbeat?: number | undefined
}

export type NotificationsHandler = { GET: RouteHandler; POST: RouteHandler; DELETE: RouteHandler }

const said = (key: string, values?: MessageValues) => ownText({ handler: handlerEn }, `handler.${key}`, values)

function fail(kind: ServiceErrorKind, message: string): never {
  throw new ServiceFailure(serviceError(kind, message))
}

const NotificationPath = {
  count: "count",
  stream: "stream",
  seen: "seen",
  read: "read",
  unread: "unread",
  archive: "archive",
  unarchive: "unarchive",
  snooze: "snooze",
} as const

function segmentsOf(params: Readonly<Record<string, string | readonly string[] | undefined>>, name: string) {
  const value = params[name]
  if (value === undefined) return []
  return isString(value) ? [value] : [...value]
}

function booleanParam(params: URLSearchParams, name: string): boolean | undefined {
  const value = params.get(name)
  return value === null ? undefined : value === "true"
}

function filterOf<Kind extends string>(params: URLSearchParams): NotificationFilter<Kind> {
  const kinds = params.getAll("kind").filter((kind): kind is Kind => kind !== "")
  const archived = booleanParam(params, "archived")
  const read = booleanParam(params, "read")
  const unseen = booleanParam(params, "unseen")
  return {
    archived: archived ?? false,
    ...(read === undefined ? {} : { read }),
    ...(unseen === undefined ? {} : { unseen }),
    ...(kinds.length === 0 ? {} : { kind: kinds }),
  }
}

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json()
    if (isRecord(body)) return body
  } catch {
    // Security: a body that isn't JSON is refused below like one that isn't an object.
  }
  return fail(ServiceErrorKind.validation, said("notJson"))
}

function idsOf(body: Record<string, unknown>): { ids: readonly string[] } {
  const ids = body.ids
  if (!Array.isArray(ids)) return fail(ServiceErrorKind.validation, said("notJson"))
  return { ids: ids.filter(isString) }
}

function storeActOrNotFound<Input>(run: ((input: Input, context: CallContext) => Promise<void>) | undefined) {
  return run ?? (() => fail(ServiceErrorKind.notFound, said("noPath")))
}

function untilOf(body: Record<string, unknown>): { until: string } {
  const until = body.until
  if (!isString(until) || Number.isNaN(Date.parse(until))) return fail(ServiceErrorKind.validation, said("notJson"))
  return { until }
}

/**
 * Route handlers for `app/api/notifications/[[...path]]/route.ts`, the contract `restNotifications` calls: the list,
 * `count`, one by id, `stream` (server-sent events with a heartbeat) and the acts, `DELETE` included, which answer 204
 * (404 for one the store lacks). Errors are RFC 9457 problems; a request without a session answers 401.
 */
export function notificationsHandler<Kind extends string = string>(
  options: NotificationsHandlerOptions<Kind>,
): NotificationsHandler {
  const { store } = options
  const param = options.param ?? "path"
  const maxPageSize = options.maxPageSize ?? 100

  function handle(run: (request: Request, path: readonly string[], context: CallContext) => Promise<Response>) {
    return async (request: Request, route: NextRouteContext) => {
      try {
        const session = await options.session?.()
        if (options.requireSignIn !== false && !isSignedIn(session))
          throw new ServiceFailure(
            serviceError(ServiceErrorKind.forbidden, said("signedOut"), {
              status: 401,
              reason: ErrorReason.unauthorized,
            }),
          )
        const path = segmentsOf(await route.params, param)
        return await run(request, path, { signal: request.signal, session })
      } catch (error) {
        return problemResponse(safeError(error))
      }
    }
  }

  return {
    GET: handle(async (request, path, context) => {
      const [first, ...rest] = path
      if (rest.length > 0) fail(ServiceErrorKind.notFound, said("noPath"))
      if (first === undefined) {
        const params = new URL(request.url).searchParams
        const size = Math.min(Math.max(Number(params.get("size") ?? 20) || 20, 1), maxPageSize)
        const cursor = params.get("cursor")
        const page = await store.service.list(
          {
            filter: filterOf<Kind>(params),
            sort: [],
            size,
            position: { cursor: cursor ?? null, direction: CursorDirection.forward },
          },
          context,
        )
        return Response.json({ items: page.items, nextCursor: page.nextCursor ?? null })
      }
      if (first === NotificationPath.count) {
        const counts = store.counts
          ? await store.counts(context)
          : {
              unseen: (await store.service.count?.({ archived: false, unseen: true }, context)) ?? 0,
              unread: (await store.service.count?.({ archived: false, read: false }, context)) ?? 0,
            }
        return Response.json(counts)
      }
      if (first === NotificationPath.stream) {
        const stream = store.stream
        return eventStream((send, signal) => stream?.(({ event, data }) => send(event, data), { ...context, signal }), {
          signal: request.signal,
          ...(options.heartbeat === undefined ? {} : { heartbeat: options.heartbeat }),
        })
      }
      return Response.json(await store.service.get(first, context))
    }),
    POST: handle(async (request, path, context) => {
      const [first, ...rest] = path
      if (rest.length > 0 || first === undefined) fail(ServiceErrorKind.notFound, said("noPath"))
      const body = await bodyOf(request)
      if (first === NotificationPath.seen) await storeActOrNotFound(store.markSeen)(untilOf(body), context)
      else if (first === NotificationPath.read)
        await store.markRead(Array.isArray(body.ids) ? idsOf(body) : untilOf(body), context)
      else if (first === NotificationPath.unread) await storeActOrNotFound(store.markUnread)(idsOf(body), context)
      else if (first === NotificationPath.archive) await storeActOrNotFound(store.archive)(idsOf(body), context)
      else if (first === NotificationPath.unarchive) await storeActOrNotFound(store.unarchive)(idsOf(body), context)
      else if (first === NotificationPath.snooze)
        await storeActOrNotFound(store.snooze)({ ...idsOf(body), ...untilOf(body) }, context)
      else fail(ServiceErrorKind.notFound, said("noPath"))
      return new Response(null, { status: 204 })
    }),
    DELETE: handle(async (request, path, context) => {
      if (path.length > 0) fail(ServiceErrorKind.notFound, said("noPath"))
      const body = await bodyOf(request)
      if (Array.isArray(body.ids)) await storeActOrNotFound(store.remove)(idsOf(body), context)
      else
        await storeActOrNotFound(store.removeAll)(
          { ...untilOf(body), ...(body.archived === true ? { archived: true } : {}) },
          context,
        )
      return new Response(null, { status: 204 })
    }),
  }
}
