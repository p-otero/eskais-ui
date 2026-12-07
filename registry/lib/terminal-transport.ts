/** A terminal's grid, in character cells. */
type TerminalTransportSize = { cols: number; rows: number }

/** Output from the process: text, or bytes as the PTY sent them (UTF-8). */
type TerminalOutput = string | Uint8Array

/**
 * Connects a `Terminal` to a process it knows nothing about: a PTY behind a WebSocket, Electron's IPC, a worker.
 * `Terminal` subscribes while it's mounted, sends keystrokes, and reports the grid's size when it changes (and once
 * it's known, so the PTY starts at the right size).
 */
type TerminalTransport = {
  /** Keystrokes and pastes for the process. */
  send: (data: string) => void
  /** Calls `write` with each piece of output; returns the unsubscribe. */
  subscribe: (write: (data: TerminalOutput) => void) => () => void
  /** The grid's new size, for the PTY (`pty.resize(cols, rows)`). */
  resize?: (size: TerminalTransportSize) => void
}

/** Checks a transport of your own, over Electron's IPC or anything else, and returns it typed. */
function createTerminalTransport(transport: TerminalTransport): TerminalTransport {
  if (typeof transport.send !== "function" || typeof transport.subscribe !== "function") {
    throw new TypeError("A terminal transport needs send and subscribe functions.")
  }
  return transport
}

/** What the WebSocket transport sends: every message is one JSON text frame. */
const terminalMessageTypes = { input: "input", resize: "resize" } as const

type TerminalClientMessage =
  | { type: typeof terminalMessageTypes.input; data: string }
  | ({ type: typeof terminalMessageTypes.resize } & TerminalTransportSize)

type WebSocketTransportOptions = {
  /** Subprotocols for a socket the transport opens from a URL. */
  protocols?: string | string[]
  /**
   * Turns a message into the frame to send; JSON text by default (`{"type":"input","data":"ls\r"}`,
   * `{"type":"resize","cols":80,"rows":24}`). Return `null` to send nothing, like a resize your server ignores.
   */
  encode?: (message: TerminalClientMessage) => TerminalFrame | null
}

type TerminalFrame = Parameters<WebSocket["send"]>[0]

const encodeJson = (message: TerminalClientMessage) => JSON.stringify(message)

/**
 * A transport over a WebSocket: each text or binary frame from the server is output, and keystrokes and sizes go out
 * through `encode`. From a URL, the socket opens on the first subscribe and closes after the last unsubscribe; a
 * socket you pass stays yours to close. Messages sent before the socket opens wait for it.
 */
function webSocketTransport(
  target: string | URL | WebSocket,
  { protocols, encode = encodeJson }: WebSocketTransportOptions = {},
): TerminalTransport & { close: () => void } {
  const url = target instanceof WebSocket ? undefined : target
  let socket = target instanceof WebSocket ? target : undefined
  let queue: TerminalFrame[] = []
  const writers = new Set<(data: TerminalOutput) => void>()

  const flush = () => {
    if (socket?.readyState !== WebSocket.OPEN) return
    for (const frame of queue) socket.send(frame)
    queue = []
  }
  const receive = (event: MessageEvent<unknown>) => {
    const { data } = event
    const output =
      typeof data === "string"
        ? data
        : data instanceof ArrayBuffer
          ? new Uint8Array(data)
          : ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
            : undefined
    if (output !== undefined) for (const write of writers) write(output)
    else if (data instanceof Blob) {
      void data.arrayBuffer().then((buffer) => {
        for (const write of writers) write(new Uint8Array(buffer))
      })
    }
  }
  const listen = (next: WebSocket) => {
    next.binaryType = "arraybuffer"
    next.addEventListener("message", receive)
    next.addEventListener("open", flush)
  }
  const unlisten = (previous: WebSocket) => {
    previous.removeEventListener("message", receive)
    previous.removeEventListener("open", flush)
  }
  const post = (message: TerminalClientMessage) => {
    const frame = encode(message)
    if (frame === null) return
    queue.push(frame)
    flush()
  }
  const release = () => {
    if (writers.size > 0 || !socket) return
    unlisten(socket)
    if (url === undefined) return
    socket.close()
    socket = undefined
    queue = []
  }

  return {
    send: (data) => {
      post({ type: terminalMessageTypes.input, data })
    },
    resize: (size) => {
      post({ type: terminalMessageTypes.resize, cols: size.cols, rows: size.rows })
    },
    subscribe(write) {
      writers.add(write)
      if (writers.size === 1) {
        if (url !== undefined && (!socket || socket.readyState >= WebSocket.CLOSING)) {
          socket = new WebSocket(url, protocols)
        }
        if (socket) listen(socket)
        flush()
      }
      return () => {
        if (!writers.delete(write) || writers.size > 0) return
        // Workaround: React's Strict Mode unsubscribes and subscribes again at once; closing waits a microtask so
        // that doesn't drop a socket that's still connecting.
        if (socket) unlisten(socket)
        queueMicrotask(release)
      }
    },
    close() {
      writers.clear()
      if (!socket) return
      unlisten(socket)
      socket.close()
      socket = undefined
      queue = []
    },
  }
}

export { createTerminalTransport, terminalMessageTypes, webSocketTransport }
export type {
  TerminalClientMessage,
  TerminalOutput,
  TerminalTransport,
  TerminalTransportSize,
  WebSocketTransportOptions,
}
