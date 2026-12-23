import { afterEach, expect, test, vi } from "vitest"

import {
  createTerminalTransport,
  webSocketTransport,
  type TerminalOutput,
  terminalMessageTypes,
} from "@/lib/terminal-transport"

class FakeSocket extends EventTarget {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static opened: FakeSocket[] = []
  readyState = FakeSocket.CONNECTING
  binaryType = "blob"
  sent: unknown[] = []
  readonly url: string
  readonly protocols: string | string[] | undefined

  constructor(url: string | URL, protocols?: string | string[]) {
    super()
    this.url = String(url)
    this.protocols = protocols
    FakeSocket.opened.push(this)
  }

  send(data: unknown) {
    this.sent.push(data)
  }

  close() {
    this.readyState = FakeSocket.CLOSED
  }

  open() {
    this.readyState = FakeSocket.OPEN
    this.dispatchEvent(new Event("open"))
  }

  receive(data: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data }))
  }
}

const socketAt = (index: number) => {
  const socket = FakeSocket.opened[index]
  if (!socket) throw new Error(`No socket ${String(index)}`)
  return socket
}

afterEach(() => {
  FakeSocket.opened = []
  vi.unstubAllGlobals()
})

test("from a URL it opens on subscribe, sends JSON once open, and passes text and bytes on", () => {
  vi.stubGlobal("WebSocket", FakeSocket)
  const transport = webSocketTransport("wss://example.test/pty", { protocols: "tty" })
  expect(FakeSocket.opened).toHaveLength(0)
  const output: TerminalOutput[] = []
  transport.subscribe((data) => output.push(data))
  const socket = socketAt(0)
  expect([socket.url, socket.protocols, socket.binaryType]).toEqual(["wss://example.test/pty", "tty", "arraybuffer"])

  transport.resize?.({ cols: 120, rows: 30 })
  transport.send("ls\r")
  expect(socket.sent).toEqual([])
  socket.open()
  expect(socket.sent).toEqual(['{"type":"resize","cols":120,"rows":30}', '{"type":"input","data":"ls\\r"}'])

  socket.receive("total 0\r\n")
  socket.receive(new Uint8Array([104, 105]).buffer)
  expect(output).toEqual(["total 0\r\n", new Uint8Array([104, 105])])
})

test("encode changes the frames and null skips one", () => {
  vi.stubGlobal("WebSocket", FakeSocket)
  const transport = webSocketTransport("wss://example.test/pty", {
    encode: (message) => (message.type === terminalMessageTypes.input ? message.data : null),
  })
  transport.subscribe(() => {})
  socketAt(0).open()
  transport.resize?.({ cols: 80, rows: 24 })
  transport.send("q")
  expect(socketAt(0).sent).toEqual(["q"])
})

test("its own socket closes after the last unsubscribe, but survives an unsubscribe and subscribe in a row", async () => {
  vi.stubGlobal("WebSocket", FakeSocket)
  const transport = webSocketTransport("wss://example.test/pty")
  transport.subscribe(() => {})()
  transport.subscribe(() => {})
  await Promise.resolve()
  expect(FakeSocket.opened).toHaveLength(1)
  expect(socketAt(0).readyState).toBe(FakeSocket.CONNECTING)

  const unsubscribe = transport.subscribe(() => {})
  unsubscribe()
  expect(socketAt(0).readyState).toBe(FakeSocket.CONNECTING)
  transport.close()
  expect(socketAt(0).readyState).toBe(FakeSocket.CLOSED)
})

test("a socket passed in stays open after the last unsubscribe", async () => {
  vi.stubGlobal("WebSocket", FakeSocket)
  const socket = new FakeSocket("wss://example.test/pty")
  socket.readyState = FakeSocket.OPEN
  const transport = webSocketTransport(socket as unknown as WebSocket)
  const output: TerminalOutput[] = []
  const unsubscribe = transport.subscribe((data) => output.push(data))
  socket.receive("hi")
  unsubscribe()
  await Promise.resolve()
  socket.receive("ignored")
  expect(output).toEqual(["hi"])
  expect(socket.readyState).toBe(FakeSocket.OPEN)
  expect(FakeSocket.opened).toHaveLength(1)
})

test("createTerminalTransport checks for send and subscribe", () => {
  const transport = { send: () => {}, subscribe: () => () => {} }
  expect(createTerminalTransport(transport)).toBe(transport)
  expect(() => createTerminalTransport({ send: () => {} } as never)).toThrow(
    "A terminal transport needs send and subscribe functions.",
  )
})
