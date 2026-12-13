import { ErrorReason, LiveEventType, ValueType } from "../core/constants.ts"
import { ServiceFailure } from "../core/errors.ts"
import { isFunction, isString } from "../core/guards.ts"
import { appError } from "../errors/adapters.ts"
import type { RetryOptions } from "../errors/define-errors.ts"
import type { JobStatus, JobStream } from "../jobs/job.ts"
import type { LiveEvent, LiveOptions } from "./live.ts"

/** What one named event turns into: events for the cache, or nothing to drop it. */
export type EventSourceReader<T, Id> = (
  data: unknown,
  event: MessageEvent<unknown>,
) => LiveEvent<T, Id> | readonly LiveEvent<T, Id>[] | undefined

/** What one named event says about the run `id`: its status, or nothing when it's about another run. */
export type EventSourceJobReader<R> = (
  data: unknown,
  event: MessageEvent<unknown>,
  id: string,
) => JobStatus<R> | undefined

/** The part of `EventSource` it uses; tests pass their own. */
export type EventSourceLike = {
  addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void
  close(): void
}

export type EventSourceHubOptions = {
  /** A function reads it on each connection: a token in the query, a path with the user's id. */
  url: string | (() => string)
  /** Sends cookies to another origin. */
  withCredentials?: boolean | undefined
  /** Default the browser's `EventSource`. */
  open?: ((url: string, init: { withCredentials: boolean }) => EventSourceLike) | undefined
}

export type EventSourceHubLiveOptions<T, Id> = {
  /**
   * Each server-sent event by its `event:` name (`message` for one without), and the live events it gives. `data` is
   * the parsed JSON, or the text when it isn't JSON. An event with no reader here is ignored.
   */
  events: Readonly<Record<string, EventSourceReader<T, Id>>>
  retry?: RetryOptions | undefined
  timeout?: number | undefined
  coalesce?: number | undefined
}

export type EventSourceHubJobOptions<R> = {
  /** Each server-sent event by its `event:` name, and the run's status it gives. A reader that throws fails the stream. */
  events: Readonly<Record<string, EventSourceJobReader<R>>>
  /** How long the stream may take to open before the run is polled instead, in ms. Default 10 000. */
  timeout?: number | undefined
}

export type EventSourceHub = {
  /** A `defineLive` source for one resource on the shared stream. */
  live<T, Id>(options: EventSourceHubLiveOptions<T, Id>): LiveOptions<T, Id>
  /** A `defineJob` `stream` on the shared stream. */
  job<R>(options: EventSourceHubJobOptions<R>): JobStream<R>
}

type Listener = {
  events: Readonly<Record<string, (data: unknown, event: MessageEvent<unknown>) => void>>
  open(): void
  drop(error: unknown): void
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
 * One server-sent events connection for many resources and jobs. It opens on the first subscriber and closes with the
 * last; a subscriber that joins an open stream is ready at once. A dropped stream is closed (the browser's own reconnect
 * with it) and fails every subscriber: each subscribes again with its own backoff, and the first one back opens the one
 * new connection the others join.
 */
export function eventSourceHub(options: EventSourceHubOptions): EventSourceHub {
  const openSource = options.open ?? browserEventSource
  const listeners = new Set<Listener>()
  let source: EventSourceLike | undefined
  let opened = false
  let heard = new Set<string>()

  function hear(name: string) {
    const own = source
    if (own === undefined || heard.has(name)) return
    heard.add(name)
    own.addEventListener(name, (event) => {
      if (source !== own) return
      const data = parsed(event.data)
      for (const listener of Array.from(listeners)) if (listeners.has(listener)) listener.events[name]?.(data, event)
    })
  }

  function drop(own: EventSourceLike) {
    source = undefined
    opened = false
    // Spec: an EventSource reconnects by itself after an error; closing it leaves one reconnect, the subscribers' own.
    own.close()
    const dropped = [...listeners]
    listeners.clear()
    const error = appError(ErrorReason.network, "The event stream dropped.")
    for (const listener of dropped) listener.drop(error)
  }

  function connect() {
    const url = isFunction(options.url) ? options.url() : options.url
    const own = openSource(url, { withCredentials: options.withCredentials === true })
    source = own
    opened = false
    heard = new Set()
    own.addEventListener("open", () => {
      if (source !== own || opened) return
      opened = true
      for (const listener of Array.from(listeners)) if (listeners.has(listener)) listener.open()
    })
    own.addEventListener("error", () => {
      if (source === own) drop(own)
    })
  }

  function listen(listener: Listener): () => void {
    listeners.add(listener)
    if (source === undefined) {
      try {
        connect()
      } catch (error) {
        listeners.delete(listener)
        throw error
      }
    }
    for (const name of Object.keys(listener.events)) hear(name)
    if (opened) listener.open()
    return () => {
      if (!listeners.delete(listener) || listeners.size > 0 || source === undefined) return
      const own = source
      source = undefined
      opened = false
      own.close()
    }
  }

  return {
    live<T, Id>(given: EventSourceHubLiveOptions<T, Id>): LiveOptions<T, Id> {
      return {
        subscribe(sink) {
          const events = Object.fromEntries(
            Object.entries(given.events).map(([name, read]) => [
              name,
              (data: unknown, event: MessageEvent<unknown>) => {
                let found: LiveEvent<T, Id> | readonly LiveEvent<T, Id>[] | undefined
                try {
                  found = read(data, event)
                } catch {
                  found = { type: LiveEventType.invalidate }
                }
                if (found === undefined) sink.ready()
                else sink.emit(found)
              },
            ]),
          )
          return listen({ events, open: () => sink.ready(), drop: (error) => sink.fail(error) })
        },
        ...(given.retry === undefined ? {} : { retry: given.retry }),
        ...(given.timeout === undefined ? {} : { timeout: given.timeout }),
        ...(given.coalesce === undefined ? {} : { coalesce: given.coalesce }),
      }
    },
    job<R>(given: EventSourceHubJobOptions<R>): JobStream<R> {
      return {
        subscribe(id, sink) {
          const events = Object.fromEntries(
            Object.entries(given.events).map(([name, read]) => [
              name,
              (data: unknown, event: MessageEvent<unknown>) => {
                let status: JobStatus<R> | undefined
                try {
                  status = read(data, event, id)
                } catch (error) {
                  sink.fail(error)
                  return
                }
                if (status !== undefined) sink.status(status)
              },
            ]),
          )
          return listen({ events, open: () => sink.ready(), drop: (error) => sink.fail(error) })
        },
        ...(given.timeout === undefined ? {} : { timeout: given.timeout }),
      }
    },
  }
}

export type EventSourceJobOptions<R> = EventSourceHubJobOptions<R> & {
  /** The run's own stream. */
  url: (id: string) => string
  /** Sends cookies to another origin. */
  withCredentials?: boolean | undefined
  /** Default the browser's `EventSource`. */
  open?: EventSourceHubOptions["open"]
}

/** A `defineJob` `stream` with a connection of its own for each run. */
export function eventSourceJob<R>(options: EventSourceJobOptions<R>): JobStream<R> {
  return {
    subscribe(id, sink, context) {
      const hub = eventSourceHub({
        url: options.url(id),
        withCredentials: options.withCredentials,
        open: options.open,
      })
      return hub.job<R>({ events: options.events }).subscribe(id, sink, context)
    },
    ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
  }
}
