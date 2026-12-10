/** Sends one server-sent event: its `event:` name and its data as JSON. */
export type EventStreamSend = (event: string, data: unknown, options?: { id?: string | undefined }) => void

export type EventStreamOptions = {
  /** Ends the stream when it aborts: pass the request's `signal`, so a closed tab stops it. */
  signal?: AbortSignal | undefined
  /** How often a comment line keeps proxies from closing an idle stream, in ms. Default 15 000; 0 sends none. */
  heartbeat?: number | undefined
  /** How long the browser waits before it reconnects, in ms (`retry:`). The browser's own by default. */
  retry?: number | undefined
  headers?: Readonly<Record<string, string>> | undefined
}

/** What `open` returns: how to stop sending, run once when the stream ends. */
export type EventStreamStop = (() => void) | void

const encoder = new TextEncoder()

function frame(event: string, data: unknown, id: string | undefined) {
  const lines = JSON.stringify(data ?? null)
    .split("\n")
    .map((line) => `data: ${line}`)
  return `${id === undefined ? "" : `id: ${id}\n`}event: ${event}\n${lines.join("\n")}\n\n`
}

/**
 * A `text/event-stream` response for a route handler: `open` gets `send` and the stream's signal, and returns how to
 * stop. A comment line beats every `heartbeat`; the stream ends when `signal` aborts or the browser goes, and
 * `Cache-Control: no-transform` and `X-Accel-Buffering: no` keep compression and proxies from holding events back.
 */
export function eventStream(
  open: (send: EventStreamSend, signal: AbortSignal) => EventStreamStop | Promise<EventStreamStop>,
  options: EventStreamOptions = {},
): Response {
  const controller = new AbortController()
  const heartbeat = options.heartbeat ?? 15_000
  let timer: ReturnType<typeof setInterval> | undefined
  let stop: EventStreamStop
  let ended = false

  const end = () => {
    if (ended) return
    ended = true
    clearInterval(timer)
    controller.abort()
    stop?.()
  }

  const body = new ReadableStream<Uint8Array>({
    async start(stream) {
      const write = (text: string) => {
        if (!ended) stream.enqueue(encoder.encode(text))
      }
      const close = () => {
        const wasOpen = !ended
        end()
        if (wasOpen) stream.close()
      }
      if (options.signal?.aborted === true) {
        close()
        return
      }
      options.signal?.addEventListener("abort", close, { once: true })
      write(options.retry === undefined ? ": open\n\n" : `retry: ${String(options.retry)}\n\n`)
      if (heartbeat > 0) timer = setInterval(() => write(": beat\n\n"), heartbeat)
      const send: EventStreamSend = (event, data, given = {}) => write(frame(event, data, given.id))
      try {
        stop = await open(send, controller.signal)
        if (ended) stop?.()
      } catch (error) {
        end()
        stream.error(error)
      }
    },
    cancel: end,
  })

  return new Response(body, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
      ...options.headers,
    },
  })
}
