import { ErrorReason, LiveEventType, ValueType } from "../core/constants.ts"
import { ServiceFailure } from "../core/errors.ts"
import { isFunction, isString } from "../core/guards.ts"
import { appError } from "../errors/adapters.ts"
import type { RetryOptions } from "../errors/define-errors.ts"
import type { LiveEvent, LiveOptions } from "./live.ts"

/** What one named event turns into: events for the cache, or nothing to drop it. */
export type EventSourceReader<T, Id> = (
  data: unknown,
  event: MessageEvent<unknown>,
) => LiveEvent<T, Id> | readonly LiveEvent<T, Id>[] | undefined

/** The part of `EventSource` it uses; tests pass their own. */
export type EventSourceLike = {
  addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void
  close(): void
}

export type EventSourceLiveOptions<T, Id> = {
  /** A function reads it on each connection: a token in the query, a path with the user's id. */
  url: string | (() => string)
  /**
   * Each server-sent event by its `event:` name (`message` for one without), and the live events it gives. `data` is
   * the parsed JSON, or the text when it isn't JSON. An event with no reader here is ignored.
   */
  events: Readonly<Record<string, EventSourceReader<T, Id>>>
  /** Sends cookies to another origin. */
  withCredentials?: boolean | undefined
  /** Default the browser's `EventSource`. */
  open?: ((url: string, init: { withCredentials: boolean }) => EventSourceLike) | undefined
  retry?: RetryOptions | undefined
  timeout?: number | undefined
  coalesce?: number | undefined
}

function parsed(raw: unknown): unknown {
  if (!isString(raw)) return raw
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

function browserEventSource(url: string, init: { withCredentials: boolean }): EventSourceLike {
  if (typeof EventSource === ValueType.undefined)
    throw new ServiceFailure(appError(ErrorReason.network, "This browser has no EventSource."))
  return new EventSource(url, init)
}

/**
 * A `defineLive` source over server-sent events: ready once the stream opens, each named event read into live events,
 * and a dropped stream failed so `defineLive` subscribes again with its backoff (the browser's own reconnect is
 * closed first). A reader that throws invalidates the resource instead.
 */
export function eventSourceLive<T, Id>(options: EventSourceLiveOptions<T, Id>): LiveOptions<T, Id> {
  const open = options.open ?? browserEventSource
  return {
    subscribe(sink) {
      const url = isFunction(options.url) ? options.url() : options.url
      const source = open(url, { withCredentials: options.withCredentials === true })
      source.addEventListener("open", () => sink.ready())
      source.addEventListener("error", () => sink.fail(appError(ErrorReason.network, "The event stream dropped.")))
      for (const [name, read] of Object.entries(options.events))
        source.addEventListener(name, (event) => {
          let events: LiveEvent<T, Id> | readonly LiveEvent<T, Id>[] | undefined
          try {
            events = read(parsed(event.data), event)
          } catch {
            events = { type: LiveEventType.invalidate }
          }
          if (events === undefined) sink.ready()
          else sink.emit(events)
        })
      return () => source.close()
    },
    ...(options.retry === undefined ? {} : { retry: options.retry }),
    ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
    ...(options.coalesce === undefined ? {} : { coalesce: options.coalesce }),
  }
}
