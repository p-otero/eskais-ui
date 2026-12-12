import { act, fireEvent, render, screen } from "@testing-library/react"
import { checkServer, mount } from "@ui-sdk/core/testing"
import { createAgent } from "@ui-sdk/react/agent"
import { afterEach, beforeAll, expect, test, vi } from "vitest"

import { createTerminalController, Terminal, type TerminalController } from "@/components/ui/terminal"
import { terminal, terminalInput } from "@/components/ui/terminal-primitive"
import { createTerminalTransport, type TerminalOutput } from "@/lib/terminal-transport"

let approve = false
const agent = createAgent({ allow: (step) => !step.confirm || approve })

beforeAll(() => {
  // Workaround: jsdom has no matchMedia, which xterm.js reads for the device pixel ratio.
  window.matchMedia = ((media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  })) as unknown as typeof window.matchMedia
})

afterEach(() => {
  approve = false
})

async function loaded(controller: TerminalController) {
  for (let tries = 0; tries < 100 && !controller.ready(); tries++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  }
  expect(controller.ready(), "xterm.js loaded").toBe(true)
  await settleWrites()
}

const settleWrites = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

function fakeTransport() {
  const writers = new Set<(data: TerminalOutput) => void>()
  const transport = createTerminalTransport({
    send: vi.fn<(data: string) => void>(),
    resize: vi.fn(),
    subscribe(write) {
      writers.add(write)
      return () => writers.delete(write)
    },
  })
  return { transport, emit: (data: TerminalOutput) => writers.forEach((write) => write(data)), writers }
}

test("output written before xterm.js loads shows once it has, text and bytes alike", async () => {
  const controller = createTerminalController()
  render(<Terminal label="Build" controller={controller} />)
  controller.write("$ npm run build\r\n")
  controller.write(new TextEncoder().encode("done in 1.2s"))
  const root = screen.getByRole("group", { name: "Build" })
  expect([root.dataset.status, root.getAttribute("aria-busy")]).toEqual(["loading", "true"])
  await loaded(controller)
  expect(controller.readScreen()).toBe("$ npm run build\ndone in 1.2s")
  expect([root.dataset.status, root.hasAttribute("aria-busy")]).toEqual(["ready", false])
})

test("the ref gives the controller, and clear, search and readBuffer work through it", async () => {
  let handle: TerminalController | null = null
  render(
    <Terminal
      label="Shell"
      ref={(value) => {
        handle = value
      }}
    />,
  )
  const controller = handle as TerminalController | null
  expect(controller).not.toBeNull()
  if (!controller) return
  controller.write("alpha\r\nbeta\r\ngamma")
  await loaded(controller)
  expect(controller.readBuffer(2)).toBe("beta\ngamma")
  expect(controller.findNext("beta")).toBe(true)
  expect(controller.selection()).toBe("beta")
  expect(controller.findNext("delta")).toBe(false)
  controller.clear()
  await settleWrites()
  expect(controller.readScreen()).toBe("gamma")
})

test("a transport's output is shown, keystrokes reach it, and it learns the grid's size", async () => {
  const { transport, emit } = fakeTransport()
  const controller = createTerminalController()
  const onData = vi.fn()
  const onResize = vi.fn()
  render(<Terminal label="Shell" controller={controller} transport={transport} onData={onData} onResize={onResize} />)
  emit("welcome\r\n$ ")
  await loaded(controller)
  expect(controller.readScreen()).toBe("welcome\n$ ")
  expect(onResize).toHaveBeenCalledWith({ cols: 80, rows: 24 })
  expect(transport.resize).toHaveBeenCalledWith({ cols: 80, rows: 24 })

  const textarea = screen.getByRole("textbox", { name: "Terminal input" })
  fireEvent.paste(textarea, { clipboardData: { getData: () => "ls -la", types: ["text/plain"] } })
  expect(onData).toHaveBeenCalledWith("ls -la", expect.objectContaining({ reason: "typing", source: "keyboard" }))
  expect(transport.send).toHaveBeenCalledWith("ls -la")
})

test("Tab goes to the shell, and Escape then Tab leaves the terminal", async () => {
  const onData = vi.fn()
  const controller = createTerminalController()
  render(<Terminal label="Shell" controller={controller} onData={onData} />)
  await loaded(controller)
  const textarea = screen.getByRole("textbox", { name: "Terminal input" })
  expect(document.getElementById(textarea.getAttribute("aria-describedby") ?? "")?.textContent).toBe(
    "Press Escape, then Tab, to leave the terminal.",
  )
  expect(fireEvent.keyDown(textarea, { key: "Tab", code: "Tab", keyCode: 9 })).toBe(false)
  expect(onData).toHaveBeenLastCalledWith("\t", expect.anything())
  fireEvent.keyDown(textarea, { key: "Escape", code: "Escape", keyCode: 27 })
  expect(onData).toHaveBeenLastCalledWith("\u001b", expect.anything())
  expect(fireEvent.keyDown(textarea, { key: "Tab", code: "Tab", keyCode: 9 })).toBe(true)
  expect(onData).toHaveBeenCalledTimes(2)
})

test("onData can drop keystrokes before the transport sees them", async () => {
  const { transport } = fakeTransport()
  const controller = createTerminalController()
  render(
    <Terminal
      label="Shell"
      controller={controller}
      transport={transport}
      onData={(_data, details) => details.cancel()}
    />,
  )
  await loaded(controller)
  const textarea = screen.getByRole("textbox", { name: "Terminal input" })
  fireEvent.paste(textarea, { clipboardData: { getData: () => "rm -rf /", types: ["text/plain"] } })
  expect(transport.send).not.toHaveBeenCalled()
})

test("a transport is unsubscribed on unmount", async () => {
  const { transport, writers } = fakeTransport()
  const controller = createTerminalController()
  const view = render(<Terminal label="Shell" controller={controller} transport={transport} />)
  await loaded(controller)
  expect(writers.size).toBe(1)
  view.unmount()
  expect(writers.size).toBe(0)
  expect(controller.ready()).toBe(false)
})

test("readOnly takes no keystrokes and hides the input from agents", async () => {
  const onData = vi.fn()
  const controller = createTerminalController()
  render(<Terminal label="Deploy log" controller={controller} onData={onData} readOnly />)
  await loaded(controller)
  expect(screen.getByRole("group", { name: "Deploy log" }).getAttribute("data-readonly")).toBe("")
  expect(screen.getByRole("group", { name: "Command input" }).hasAttribute("data-agent-confirm")).toBe(false)
  fireEvent.paste(screen.getByRole("textbox", { name: "Terminal input" }), {
    clipboardData: { getData: () => "ls", types: ["text/plain"] },
  })
  expect(onData).not.toHaveBeenCalled()
  expect(agent.snapshot().some((entry) => !entry.offPage && entry.label === "Command input")).toBe(false)
})

test("labels name the terminal's parts, and screen reader mode reaches xterm.js", async () => {
  const controller = createTerminalController()
  render(
    <Terminal
      label="Consola"
      controller={controller}
      onData={() => {}}
      screenReaderMode
      labels={{ input: "Entrada de órdenes", prompt: "Entrada del terminal", inputConfirm: "Escribe en el terminal" }}
    />,
  )
  await loaded(controller)
  expect(screen.getByRole("group", { name: "Entrada de órdenes" }).getAttribute("data-agent-confirm")).toBe(
    "Escribe en el terminal",
  )
  expect(screen.getByRole("textbox", { name: "Entrada del terminal" }).isConnected).toBe(true)
  expect(document.querySelector(".xterm-accessibility")).toBeTruthy()
})

test("an agent reads the screen, and its keystrokes wait for a person", async () => {
  const onData = vi.fn()
  const controller = createTerminalController()
  render(<Terminal label="Dev server" controller={controller} onData={onData} />)
  controller.write("VITE ready in 312 ms\r\n  Local: http://localhost:5173/")
  await loaded(controller)

  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more" && entry.component !== "closed")
  for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
  const labels = components.map((entry) => entry.label)
  expect(labels).toContain("Dev server")
  expect(labels).toContain("Command input")

  const read = await agent.act({ steps: [{ ref: "Dev server", action: "readScreen" }] })
  expect(read.ok, read.error?.message).toBe(true)
  expect(JSON.stringify(read)).toContain("VITE ready in 312 ms")

  const run = { steps: [{ ref: "Command input", action: "run", args: ["npm test"] }] }
  expect((await agent.act(run)).ok).toBe(false)
  expect(onData).not.toHaveBeenCalled()
  approve = true
  const approved = await agent.act(run)
  expect(approved.ok, approved.error?.message).toBe(true)
  expect(onData).toHaveBeenCalledWith("npm test\r", expect.objectContaining({ source: "agent", reason: "imperative" }))

  const searched = await agent.act({ steps: [{ ref: "Dev server", action: "search", args: ["localhost"] }] })
  expect(searched.ok, searched.error?.message).toBe(true)
  expect(controller.selection()).toBe("localhost")
  const missing = await agent.act({ steps: [{ ref: "Dev server", action: "search", args: ["webpack"] }] })
  expect(missing.error?.message).toContain('search found no match for "webpack".')

  const cleared = await agent.act({ steps: [{ ref: "Dev server", action: "clear" }] })
  expect(cleared.ok, cleared.error?.message).toBe(true)
  await settleWrites()
  expect(controller.readScreen()).toBe("  Local: http://localhost:5173/")
})

test("primitive: actions before the terminal has loaded, or with nothing connected, fail with why", () => {
  const view = mount(terminal, {}, `<root aria-label="Shell"></root>`)
  const input = mount(terminalInput, {}, `<root aria-label="Keys"></root>`)
  const readOnly = mount(terminalInput, { readOnly: true, onData: () => {} }, `<root aria-label="Keys"></root>`)
  try {
    expect(() => view.api.readScreen()).toThrow(
      "readScreen isn't available until the terminal has loaded (status: idle).",
    )
    expect(view.api.clear(new MouseEvent("click"))).toBe(false)
    expect(() => input.api.sendInput("ls")).toThrow("sendInput isn't available: the terminal isn't connected.")
    expect(() => readOnly.api.run("ls")).toThrow("run isn't available: the terminal is read-only.")
    expect(readOnly.api.typed("ls")).toBe(false)
  } finally {
    view.unmount()
    input.unmount()
    readOnly.unmount()
  }
})

test("primitive: an input the app cancels throws for a call and returns false for typing", () => {
  const view = mount(
    terminalInput,
    { onData: (_data: string, details: { cancel: () => void }) => details.cancel() },
    `<root aria-label="Keys"></root>`,
  )
  try {
    expect(() => view.api.sendInput("\u0003")).toThrow("sendInput was refused by the app.")
    expect(view.api.typed("x")).toBe(false)
  } finally {
    view.unmount()
  }
})

test("primitive: renders on the server", () => {
  checkServer(terminal, {}, `<root aria-label="Shell"></root>`)
  checkServer(terminalInput, { agentConfirm: "Types into the shell" }, `<root aria-label="Keys"></root>`)
})

const drawn = (host: HTMLElement | undefined) => getComputedStyle(host!.querySelector(".xterm-rows")!).fontSize

test("a density switch reaches a terminal out of view once it comes near, and one in view at once", async () => {
  const observers: { callback: IntersectionObserverCallback; targets: Element[] }[] = []
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      targets: Element[] = []
      constructor(callback: IntersectionObserverCallback) {
        observers.push({ callback, targets: this.targets })
      }
      observe(target: Element) {
        this.targets.push(target)
      }
      disconnect() {}
    },
  )
  const sizes = document.createElement("style")
  sizes.textContent = `[data-slot="terminal-screen"] { font-size: 16px } [data-density="compact"] [data-slot="terminal-screen"] { font-size: 12px }`
  document.head.append(sizes)
  const near = createTerminalController()
  const far = createTerminalController()
  render(
    <>
      <Terminal label="Near" controller={near} />
      <Terminal label="Far" controller={far} />
    </>,
  )
  await loaded(near)
  await loaded(far)
  const [nearHost, farHost] = [...document.querySelectorAll<HTMLElement>('[data-slot="terminal-screen"]')]
  const intersect = (host: HTMLElement | undefined, isIntersecting: boolean) => {
    for (const observer of observers.filter(({ targets }) => targets.includes(host!)))
      observer.callback(
        [{ isIntersecting, target: host! } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      )
  }
  expect([drawn(nearHost), drawn(farHost)]).toEqual(["16px", "16px"])

  act(() => {
    intersect(nearHost, true)
    intersect(farHost, false)
  })
  document.documentElement.dataset.density = "compact"
  await settleWrites()
  expect([drawn(nearHost), drawn(farHost)]).toEqual(["12px", "16px"])

  act(() => {
    intersect(farHost, true)
  })
  expect(drawn(farHost)).toBe("12px")

  delete document.documentElement.dataset.density
  sizes.remove()
  vi.unstubAllGlobals()
})
