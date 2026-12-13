import type { RetryOptions } from "../errors/define-errors.ts"
import { eventSourceHub, type EventSourceLike, type EventSourceReader } from "./event-source-hub.ts"
import type { LiveOptions } from "./live.ts"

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

/**
 * A `defineLive` source over server-sent events: ready once the stream opens, each named event read into live events,
 * and a dropped stream failed so `defineLive` subscribes again with its backoff (the browser's own reconnect is
 * closed first). A reader that throws invalidates the resource instead. It's an `eventSourceHub` with one resource:
 * for several resources on one stream, share a hub.
 */
export function eventSourceLive<T, Id>(options: EventSourceLiveOptions<T, Id>): LiveOptions<T, Id> {
  return eventSourceHub(options).live(options)
}
